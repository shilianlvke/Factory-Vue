/* ============================================================
   engine · procedural planets (no textures)
   ============================================================ */

import * as THREE from 'three'

const NOISE = /* glsl */ `
float hash31(vec3 p) {
  p = fract(p * 0.3183099 + vec3(0.11, 0.17, 0.13));
  p *= 17.0;
  return fract(p.x * p.y * p.z * (p.x + p.y + p.z));
}
float vnoise(vec3 x) {
  vec3 i = floor(x);
  vec3 f = fract(x);
  f = f * f * (3.0 - 2.0 * f);
  return mix(
    mix(mix(hash31(i + vec3(0,0,0)), hash31(i + vec3(1,0,0)), f.x),
        mix(hash31(i + vec3(0,1,0)), hash31(i + vec3(1,1,0)), f.x), f.y),
    mix(mix(hash31(i + vec3(0,0,1)), hash31(i + vec3(1,0,1)), f.x),
        mix(hash31(i + vec3(0,1,1)), hash31(i + vec3(1,1,1)), f.x), f.y),
    f.z);
}
float fbm(vec3 p) {
  float s = 0.0;
  float a = 0.5;
  for (int i = 0; i < 4; i++) {
    s += a * vnoise(p);
    p = p * 2.07 + vec3(7.3, 3.1, 5.7);
    a *= 0.5;
  }
  return s;
}
float fbm2(vec3 p) {
  float s = 0.0;
  float a = 0.5;
  for (int i = 0; i < 3; i++) {
    s += a * vnoise(p);
    p = p * 2.11 + vec3(2.7, 8.1, 4.3);
    a *= 0.5;
  }
  return s;
}
float hash12(vec2 p) {
  vec3 p3 = fract(vec3(p.xyx) * 0.1031);
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.x + p3.y) * p3.z);
}
`

const PLANET_VERT = /* glsl */ `
varying vec3 vN;
varying vec3 vP;
varying vec3 vW;
void main() {
  vN = normalize(mat3(modelMatrix) * normal);
  vP = normalize(position);
  vec4 wp = modelMatrix * vec4(position, 1.0);
  vW = wp.xyz;
  gl_Position = projectionMatrix * viewMatrix * wp;
}
`

const PLANET_FRAG = /* glsl */ `
uniform float uTime;
uniform float uSeed;
uniform float uMode;
uniform vec3 uSunDir;
uniform vec3 uSunColor;
uniform vec3 uOcean;
uniform vec3 uLand;
uniform vec3 uHigh;
uniform vec3 uIce;
uniform vec3 uAtmo;
uniform float uSea;
varying vec3 vN;
varying vec3 vP;
varying vec3 vW;

${NOISE}

void main() {
  vec3 n = normalize(vN);
  vec3 p = normalize(vP);
  vec3 V = normalize(cameraPosition - vW);

  vec3 warp = vec3(
    fbm2(p * 1.45 + uSeed),
    fbm2(p * 1.45 + uSeed + 19.3),
    fbm2(p * 1.45 + uSeed + 41.7)
  );

  float h = fbm(p * 2.35 + warp * 0.62 + uSeed * 0.11);
  float detail = fbm2(p * 7.2 + warp * 0.25 + uSeed * 0.31);
  h = h * 0.74 + detail * 0.26;

  float sea = uSea;
  float land = smoothstep(sea - 0.012, sea + 0.012, h);
  float shore = smoothstep(sea - 0.05, sea + 0.05, h);
  float iceMask = smoothstep(0.74, 0.9, abs(p.y) + detail * 0.06);

  vec3 deep = uOcean * 0.35;
  vec3 shallow = mix(uOcean, uHigh, 0.22);
  vec3 oceanCol = mix(deep, shallow, smoothstep(sea - 0.13, sea, h));

  vec3 lowLand = mix(uLand * 0.82, uLand, smoothstep(sea, sea + 0.1, h));
  vec3 landCol = mix(lowLand, uHigh, smoothstep(sea + 0.1, sea + 0.26, h));
  landCol = mix(landCol, uIce, iceMask);

  vec3 albedo = mix(oceanCol, landCol, land);

  // micro surface variation keeps large planets from looking flat
  float micro = fbm2(p * 23.0 + vec3(uSeed * 4.7));
  albedo *= 0.86 + micro * 0.3;
  float grain = fbm2(p * 71.0 + vec3(uSeed * 9.3));
  albedo *= 0.93 + grain * 0.14;

  // gas giant
  if (uMode > 0.5 && uMode < 1.5) {
    float bandPhase = p.y * 11.0 + fbm2(p * 2.1 + uSeed + uTime * 0.004) * 2.4;
    float b1 = sin(bandPhase);
    float b2 = sin(p.y * 27.0 + fbm2(p * 4.3 + uSeed) * 3.0);
    albedo = mix(uOcean, uLand, smoothstep(-0.75, 0.75, b1));
    albedo = mix(albedo, uHigh, smoothstep(0.55, 0.92, b2) * 0.45);
    float storm = smoothstep(0.83, 0.94, fbm2(p * 3.0 + vec3(4.0, 0.0, 0.0) + uSeed));
    albedo = mix(albedo, uIce, storm * 0.42);
    land = 0.0;
    iceMask = 0.0;
  }

  // ice world
  if (uMode > 1.5 && uMode < 2.5) {
    float crack = 1.0 - smoothstep(0.0, 0.045, abs(detail - 0.5));
    albedo = mix(uOcean, uIce, smoothstep(sea - 0.06, sea + 0.08, h));
    albedo = mix(albedo, uHigh, crack * 0.55);
    albedo *= 0.92 + detail * 0.2;
    land = 0.55;
  }

  // volcanic
  if (uMode > 2.5 && uMode < 3.5) {
    float crack = 1.0 - smoothstep(0.0, 0.055, abs(detail - 0.5));
    float low = 1.0 - smoothstep(sea, sea + 0.12, h);
    albedo = mix(uLand, uHigh, smoothstep(sea, sea + 0.24, h));
    albedo += vec3(1.0, 0.22, 0.04) * crack * low * 2.6;
    land = 1.0;
    iceMask = 0.0;
  }

  // crystalline
  if (uMode > 3.5 && uMode < 4.5) {
    float facet = pow(abs(sin((p.x + p.y * 1.4 + p.z * 0.8) * 15.0 + h * 12.0)), 10.0);
    albedo = mix(uOcean, uLand, smoothstep(sea - 0.05, sea + 0.15, h));
    albedo = mix(albedo, uHigh, facet * 0.85);
    albedo += uAtmo * facet * 0.18;
    land = 0.8;
  }

  // relic
  if (uMode > 4.5) {
    float grid = max(
      smoothstep(0.965, 0.995, abs(sin(p.x * 26.0 + p.z * 7.0))),
      smoothstep(0.965, 0.995, abs(sin(p.z * 31.0 - p.y * 9.0)))
    );
    albedo = mix(uLand, uHigh, smoothstep(sea - 0.04, sea + 0.22, h));
    albedo += uAtmo * grid * 0.55;
    land = 1.0;
    iceMask *= 0.3;
  }

  float ndl = dot(n, uSunDir);
  float diff = max(ndl, 0.0);
  float day = smoothstep(-0.18, 0.32, ndl);

  vec3 col = albedo * (uAtmo * 0.045 + diff * uSunColor * 1.28);

  // ocean specular
  if (uMode < 0.5) {
    vec3 H = normalize(V + uSunDir);
    float spec = pow(max(dot(n, H), 0.0), 96.0);
    col += uSunColor * spec * (1.0 - land) * (1.0 - iceMask) * 1.5;
    col += uAtmo * spec * 0.2;
  }

  // city lights / relic lights on the night side
  float night = 1.0 - smoothstep(-0.12, 0.16, ndl);
  float cityNoise = fbm2(p * 19.0 + uSeed * 5.0);
  float cities = smoothstep(0.74, 0.79, cityNoise) * land * (1.0 - iceMask) * night;
  if (uMode > 4.5) {
    col += uAtmo * cities * 0.5;
  } else if (uMode < 0.5 || (uMode > 1.5 && uMode < 2.5)) {
    col += vec3(1.0, 0.58, 0.26) * cities * 0.26;
  }

  // terminator warmth
  col += uSunColor * vec3(0.16, 0.06, 0.02) * smoothstep(0.22, -0.18, ndl) * (0.4 + land * 0.6);

  // atmosphere rim
  float fres = pow(1.0 - max(dot(n, V), 0.0), 3.0);
  col += uAtmo * fres * (0.22 + day * 0.95) * 1.15;

  // faint global haze
  col += uAtmo * (0.012 + 0.02 * day);

  gl_FragColor = vec4(col, 1.0);
}
`

const CLOUD_FRAG = /* glsl */ `
uniform float uTime;
uniform float uSeed;
uniform vec3 uColor;
uniform vec3 uSunDir;
uniform float uOpacity;
varying vec3 vN;
varying vec3 vP;
varying vec3 vW;

${NOISE}

void main() {
  vec3 p = normalize(vP);
  vec3 n = normalize(vN);
  float a = fbm(p * 4.8 + vec3(uTime * 0.006, 0.0, uTime * 0.002) + uSeed);
  float b = fbm2(p * 13.0 - vec3(uTime * 0.003, 0.0, 0.0) + uSeed * 2.0);
  float c = smoothstep(0.55, 0.8, a * 0.7 + b * 0.3);
  float light = smoothstep(-0.2, 0.38, dot(n, uSunDir));
  float alpha = c * uOpacity * (0.08 + 0.92 * light);
  if (alpha < 0.004) discard;
  gl_FragColor = vec4(uColor, alpha);
}
`

const ATMO_FRAG = /* glsl */ `
uniform vec3 uColor;
uniform float uStrength;
varying vec3 vN;
varying vec3 vP;
varying vec3 vW;
void main() {
  vec3 n = normalize(vN);
  vec3 V = normalize(cameraPosition - vW);
  float fres = pow(1.0 - max(dot(n, V), 0.0), 3.4);
  float alpha = fres * uStrength;
  if (alpha < 0.002) discard;
  gl_FragColor = vec4(uColor, alpha);
}
`

const RING_FRAG = /* glsl */ `
uniform vec3 uColor;
uniform float uInner;
uniform float uOuter;
uniform float uOpacity;
uniform float uTime;
uniform vec3 uPlanetCenter;
uniform float uPlanetRadius;
uniform vec3 uSunDir;
varying vec2 vLocal;
varying vec3 vW;

${NOISE}

void main() {
  float r = length(vLocal);
  float t = (r - uInner) / max(uOuter - uInner, 0.001);
  float bands = 0.5 + 0.5 * sin(t * 86.0 + sin(t * 19.0) * 2.2);
  float fine = 0.5 + 0.5 * sin(t * 240.0 + 1.4);
  float grain = hash12(vec2(floor(t * 420.0), 3.0));
  float density = smoothstep(0.0, 0.08, t) * (1.0 - smoothstep(0.82, 1.0, t));
  density *= 0.28 + 0.72 * (bands * 0.62 + fine * 0.2 + grain * 0.18);

  vec3 oc = uPlanetCenter - vW;
  float tca = dot(oc, uSunDir);
  if (tca > 0.0) {
    float d2 = dot(oc, oc) - tca * tca;
    float pr = uPlanetRadius;
    if (d2 < pr * pr) {
      density *= mix(0.06, 1.0, smoothstep(pr * pr * 0.86, pr * pr, d2));
    }
  }

  vec3 V = normalize(cameraPosition - vW);
  float forward = pow(max(dot(-V, uSunDir), 0.0), 3.0);
  density *= 0.55 + 0.45 * forward;

  float alpha = density * uOpacity;
  if (alpha < 0.003) discard;
  gl_FragColor = vec4(uColor * (0.78 + 0.3 * bands), alpha);
}
`

const RING_VERT = /* glsl */ `
varying vec2 vLocal;
varying vec3 vW;
void main() {
  vLocal = position.xy;
  vec4 wp = modelMatrix * vec4(position, 1.0);
  vW = wp.xyz;
  gl_Position = projectionMatrix * viewMatrix * wp;
}
`

const MODES = { verdant: 0, pelagic: 0, arid: 0, cryo: 2, volcanic: 3, gas: 1, crystal: 4, relic: 5 }

export const SUN_DIR = new THREE.Vector3(0.32, 0.4, 0.86).normalize()
export const SUN_COLOR = new THREE.Color(1.0, 0.92, 0.82)

function colorFrom(hex: any) {
  return new THREE.Color(hex)
}

export function createPlanet({
  radius = 50,
  type = 'verdant',
  seed = 1,
  segments = 96,
  ring = null,
  ringColor = '#b99a6a',
  ringOpacity = 0.52,
  cloudOpacity = null,
  atmosphere = 1.0,
  rotation = 0.012
}: any = {}) {
  const c = type?.colors || type || {}
  const group = new THREE.Group()

  const uniforms = {
    uTime: { value: 0 },
    uSeed: { value: seed },
    uMode: { value: (MODES as Record<string, number>)[type?.id] ?? 0 },
    uSunDir: { value: SUN_DIR.clone() },
    uSunColor: { value: SUN_COLOR.clone() },
    uOcean: { value: colorFrom(c.ocean || '#123c4a') },
    uLand: { value: colorFrom(c.land || '#6f9d67') },
    uHigh: { value: colorFrom(c.high || '#c9b681') },
    uIce: { value: colorFrom(c.ice || '#dbe7e2') },
    uAtmo: { value: colorFrom(c.atmo || '#8fd8c4') },
    uSea: { value: type?.id === 'pelagic' ? 0.58 : type?.id === 'arid' ? 0.4 : type?.id === 'gas' ? 0.5 : 0.51 }
  }

  const surfaceMat = new THREE.ShaderMaterial({
    uniforms,
    vertexShader: PLANET_VERT,
    fragmentShader: PLANET_FRAG,
    depthWrite: true,
    depthTest: true
  })
  const surface = new THREE.Mesh(new THREE.SphereGeometry(radius, segments, Math.floor(segments * 0.62)), surfaceMat)
  surface.rotation.z = 0.18
  group.add(surface)

  const cloudUniforms = {
    uTime: { value: 0 },
    uSeed: { value: seed + 3.1 },
    uColor: { value: colorFrom(c.cloud || '#e2ece7') },
    uSunDir: { value: SUN_DIR.clone() },
    uOpacity: { value: cloudOpacity ?? (type?.id === 'gas' ? 0.26 : type?.id === 'lava' ? 0.2 : 0.62) }
  }
  const cloudMat = new THREE.ShaderMaterial({
    uniforms: cloudUniforms,
    vertexShader: PLANET_VERT,
    fragmentShader: CLOUD_FRAG,
    transparent: true,
    depthWrite: false,
    depthTest: true
  })
  const clouds = new THREE.Mesh(
    new THREE.SphereGeometry(radius * 1.012, segments, Math.floor(segments * 0.6)),
    cloudMat
  )
  clouds.rotation.z = 0.18
  group.add(clouds)

  const atmoUniforms = {
    uColor: { value: colorFrom(c.atmo || '#8fd8c4') },
    uStrength: { value: 0.72 * atmosphere }
  }
  const atmoMat = new THREE.ShaderMaterial({
    uniforms: atmoUniforms,
    vertexShader: PLANET_VERT,
    fragmentShader: ATMO_FRAG,
    transparent: true,
    depthWrite: false,
    depthTest: true,
    blending: THREE.AdditiveBlending,
    side: THREE.FrontSide
  })
  const atmo = new THREE.Mesh(new THREE.SphereGeometry(radius * 1.055, 64, 40), atmoMat)
  group.add(atmo)

  let ringMesh: any = null
  if (ring) {
    const inner = radius * ring[0]
    const outer = radius * ring[1]
    const geo = new THREE.RingGeometry(inner, outer, 256, 3)
    const mat = new THREE.ShaderMaterial({
      uniforms: {
        uColor: { value: colorFrom(ringColor) },
        uInner: { value: inner },
        uOuter: { value: outer },
        uOpacity: { value: ringOpacity },
        uTime: { value: 0 },
        uPlanetCenter: { value: new THREE.Vector3() },
        uPlanetRadius: { value: radius },
        uSunDir: { value: SUN_DIR.clone() }
      },
      vertexShader: RING_VERT,
      fragmentShader: RING_FRAG,
      transparent: true,
      depthWrite: false,
      depthTest: true,
      side: THREE.DoubleSide
    })
    ringMesh = new THREE.Mesh(geo, mat)
    ringMesh.rotation.x = -Math.PI / 2 + 0.32
    ringMesh.rotation.z = -0.16
    group.add(ringMesh)
  }

  const api = {
    group,
    surface,
    clouds,
    atmo,
    ring: ringMesh,
    uniforms,
    cloudUniforms,
    atmoUniforms,
    radius,
    typeId: type?.id || 'verdant',
    target: null as any,
    spin: rotation,
    cloudSpin: rotation * 1.6,
    setType(next: any) {
      const nc = next?.colors || next || {}
      api.typeId = next?.id || api.typeId
      uniforms.uMode.value = (MODES as Record<string, number>)[api.typeId] ?? 0
      uniforms.uSea.value =
        api.typeId === 'pelagic' ? 0.58 : api.typeId === 'arid' ? 0.4 : api.typeId === 'gas' ? 0.5 : 0.51
      api.target = {
        ocean: colorFrom(nc.ocean || '#123c4a'),
        land: colorFrom(nc.land || '#6f9d67'),
        high: colorFrom(nc.high || '#c9b681'),
        ice: colorFrom(nc.ice || '#dbe7e2'),
        atmo: colorFrom(nc.atmo || '#8fd8c4'),
        cloud: colorFrom(nc.cloud || '#e2ece7')
      }
      cloudUniforms.uOpacity.value =
        api.typeId === 'gas' ? 0.26 : api.typeId === 'volcanic' ? 0.2 : api.typeId === 'relic' ? 0.35 : 0.62
    },
    setSun(dir: any, color: any) {
      uniforms.uSunDir.value.copy(dir)
      cloudUniforms.uSunDir.value.copy(dir)
      if (ringMesh) ringMesh.material.uniforms.uSunDir.value.copy(dir)
      uniforms.uSunColor.value.copy(color || SUN_COLOR)
    },
    snap() {
      if (!api.target) return
      uniforms.uOcean.value.copy(api.target.ocean)
      uniforms.uLand.value.copy(api.target.land)
      uniforms.uHigh.value.copy(api.target.high)
      uniforms.uIce.value.copy(api.target.ice)
      uniforms.uAtmo.value.copy(api.target.atmo)
      cloudUniforms.uColor.value.copy(api.target.cloud)
    },
    update(dt: any, time: any) {
      uniforms.uTime.value = time
      cloudUniforms.uTime.value = time
      surface.rotation.y += dt * api.spin
      clouds.rotation.y += dt * api.cloudSpin
      atmo.rotation.y -= dt * api.spin * 0.2
      if (ringMesh) {
        ringMesh.material.uniforms.uTime.value = time
        ringMesh.material.uniforms.uPlanetCenter.value.copy(group.position)
      }
      if (api.target) {
        const k = 1 - Math.exp(-dt * 2.6)
        uniforms.uOcean.value.lerp(api.target.ocean, k)
        uniforms.uLand.value.lerp(api.target.land, k)
        uniforms.uHigh.value.lerp(api.target.high, k)
        uniforms.uIce.value.lerp(api.target.ice, k)
        uniforms.uAtmo.value.lerp(api.target.atmo, k)
        cloudUniforms.uColor.value.lerp(api.target.cloud, k)
        if (api.target.atmo) atmoUniforms.uColor.value.lerp(api.target.atmo, k)
      }
    }
  }

  if (type?.colors) {
    // start already on the requested palette
    api.target = {
      ocean: colorFrom(c.ocean),
      land: colorFrom(c.land),
      high: colorFrom(c.high),
      ice: colorFrom(c.ice),
      atmo: colorFrom(c.atmo),
      cloud: colorFrom(c.cloud)
    }
  }

  return api
}

export function createStarSprite(size: any = 200, color: any = '#ffe6c0') {
  const canvas = document.createElement('canvas')
  canvas.width = 256
  canvas.height = 256
  const ctx = canvas.getContext('2d')!
  const g = ctx.createRadialGradient(128, 128, 0, 128, 128, 128)
  g.addColorStop(0, '#ffffff')
  g.addColorStop(0.12, color)
  g.addColorStop(0.34, 'rgba(255,180,110,0.28)')
  g.addColorStop(1, 'rgba(255,140,80,0)')
  ctx.fillStyle = g
  ctx.fillRect(0, 0, 256, 256)
  const tex = new THREE.CanvasTexture(canvas)
  tex.colorSpace = THREE.SRGBColorSpace
  const mat = new THREE.SpriteMaterial({
    map: tex,
    transparent: true,
    blending: THREE.AdditiveBlending,
    depthWrite: false
  })
  const sprite = new THREE.Sprite(mat)
  sprite.scale.setScalar(size)
  return sprite
}
