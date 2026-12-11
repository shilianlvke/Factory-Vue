/* ============================================================
   engine · unified deep-space background
   ============================================================ */

import * as THREE from '../../vendor/three.module.js';

const BAND_N = new THREE.Vector3(0.3, 0.62, -0.72).normalize();

const STAR_VERT = /* glsl */ `
attribute float aSize;
attribute float aPhase;
attribute vec3 aColor;
uniform float uTime;
uniform float uPixelRatio;
uniform float uWarp;
varying vec3 vColor;
varying float vAlpha;
void main() {
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  gl_Position = projectionMatrix * mv;
  float d = max(-mv.z, 1.0);
  float twinkle = 0.6 + 0.4 * sin(uTime * (0.35 + aPhase * 0.8) + aPhase * 6.2831853);
  vColor = aColor;
  vAlpha = twinkle;
  gl_PointSize = clamp(aSize * uPixelRatio * (1380.0 / d) * (1.0 + uWarp * 1.6), 0.7, 18.0);
}
`;

const STAR_FRAG = /* glsl */ `
varying vec3 vColor;
varying float vAlpha;
void main() {
  vec2 p = gl_PointCoord - 0.5;
  float d = length(p) * 2.0;
  float a = smoothstep(1.0, 0.05, d);
  a = pow(a, 1.7);
  if (a < 0.01) discard;
  gl_FragColor = vec4(vColor * (0.5 + vAlpha * 0.8), a * vAlpha);
}
`;

const NEBULA_VERT = /* glsl */ `
varying vec3 vDir;
void main() {
  vDir = normalize(position);
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
`;

const NEBULA_FRAG = /* glsl */ `
uniform float uTime;
uniform float uAurora;
varying vec3 vDir;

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
    mix(mix(hash31(i + vec3(0, 0, 0)), hash31(i + vec3(1, 0, 0)), f.x),
        mix(hash31(i + vec3(0, 1, 0)), hash31(i + vec3(1, 1, 0)), f.x), f.y),
    mix(mix(hash31(i + vec3(0, 0, 1)), hash31(i + vec3(1, 0, 1)), f.x),
        mix(hash31(i + vec3(0, 1, 1)), hash31(i + vec3(1, 1, 1)), f.x), f.y),
    f.z);
}

float fbm(vec3 p) {
  float s = 0.0;
  float a = 0.5;
  for (int i = 0; i < 4; i++) {
    s += a * vnoise(p);
    p = p * 2.03 + vec3(11.3, 7.7, 3.1);
    a *= 0.5;
  }
  return s;
}

void main() {
  vec3 d = normalize(vDir);
  vec3 bandN = normalize(vec3(0.30, 0.62, -0.72));
  float band = exp(-pow(dot(d, bandN) / 0.30, 2.0));
  float bandWide = exp(-pow(dot(d, bandN) / 0.58, 2.0));

  float n1 = fbm(d * 2.1 + vec3(0.0, uTime * 0.0015, 0.0));
  float n2 = fbm(d * 5.4 - vec3(uTime * 0.0012, 0.0, 0.0));
  float dust = smoothstep(0.52, 0.78, n2);
  float core = pow(max(0.0, dot(d, normalize(vec3(-0.35, 0.18, -0.92)))), 8.0);

  vec3 base = vec3(0.008, 0.013, 0.022);
  vec3 cool = vec3(0.040, 0.085, 0.105);
  vec3 warm = vec3(0.115, 0.073, 0.040);

  vec3 col = base;
  col += cool * band * smoothstep(0.28, 0.72, n1) * 0.85;
  col += warm * bandWide * dust * 0.38;
  col += vec3(0.05, 0.09, 0.11) * bandWide * core * 0.75;
  col += vec3(0.018, 0.052, 0.058) * smoothstep(0.55, 0.95, n1) * 0.55;

  // slow aurora veil · ribbons become visible only when the event fires
  float auroraField = fbm(d * vec3(4.2, 9.0, 4.2) + vec3(3.0, uTime * 0.003, 1.0));
  float curtain = smoothstep(0.52, 0.8, auroraField);
  float ribs = pow(0.5 + 0.5 * sin(d.x * 26.0 + d.z * 13.0 + auroraField * 6.0), 3.0);
  col += vec3(0.022, 0.12, 0.10) * curtain * (0.08 + uAurora * 0.95) * (0.45 + ribs * 0.75);

  // dust lanes
  col *= 1.0 - dust * band * 0.45;

  gl_FragColor = vec4(col, 1.0);
}
`;

function makeGlowTexture(size = 256, inner = 'rgba(255,255,255,1)', mid = 'rgba(255,214,160,0.55)') {
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const ctx = c.getContext('2d');
  const g = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  g.addColorStop(0, inner);
  g.addColorStop(0.18, mid);
  g.addColorStop(0.46, 'rgba(255,170,110,0.12)');
  g.addColorStop(1, 'rgba(255,150,90,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, size, size);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function starColor() {
  const r = Math.random();
  if (r < 0.58) return new THREE.Color(0.72, 0.83, 1.0);
  if (r < 0.8) return new THREE.Color(1.0, 0.9, 0.76);
  if (r < 0.92) return new THREE.Color(1.0, 0.76, 0.52);
  return new THREE.Color(0.58, 0.9, 1.0);
}

export class Background {
  constructor(scene, renderer) {
    this.scene = scene;
    this.renderer = renderer;
    this.group = new THREE.Group();
    this.group.frustumCulled = false;
    scene.add(this.group);

    this.buildNebula();
    this.buildStars(170000);
    this.buildDust();
    this.buildSun();
    this.aurora = 0;
  }

  buildNebula() {
    const geo = new THREE.SphereGeometry(5200, 64, 48);
    const mat = new THREE.ShaderMaterial({
      uniforms: {
        uTime: { value: 0 },
        uAurora: { value: 0 },
      },
      vertexShader: NEBULA_VERT,
      fragmentShader: NEBULA_FRAG,
      side: THREE.BackSide,
      depthWrite: false,
      depthTest: false,
      fog: false,
    });
    this.nebulaMat = mat;
    const mesh = new THREE.Mesh(geo, mat);
    mesh.frustumCulled = false;
    mesh.renderOrder = -100;
    this.group.add(mesh);
  }

  buildStars(count) {
    const geo = new THREE.BufferGeometry();
    const pos = new Float32Array(count * 3);
    const col = new Float32Array(count * 3);
    const size = new Float32Array(count);
    const phase = new Float32Array(count);

    const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), BAND_N);
    const v = new THREE.Vector3();

    for (let i = 0; i < count; i++) {
      const theta = Math.random() * Math.PI * 2;
      const yRaw = Math.random() * 2 - 1;
      const yy = Math.sign(yRaw) * Math.pow(Math.abs(yRaw), 2.1);
      const rr = Math.sqrt(Math.max(0, 1 - yy * yy));
      v.set(Math.cos(theta) * rr, yy * 0.55, Math.sin(theta) * rr).normalize();
      v.applyQuaternion(q);

      const radius = i < count * 0.014 ? 380 + Math.random() * 680 : 1000 + Math.pow(Math.random(), 0.55) * 2200;
      pos[i * 3] = v.x * radius;
      pos[i * 3 + 1] = v.y * radius;
      pos[i * 3 + 2] = v.z * radius;

      const c = starColor();
      const bright = i < count * 0.014 ? 0.6 + Math.random() * 0.32 : 0.32 + Math.random() * 0.6;
      col[i * 3] = c.r * bright;
      col[i * 3 + 1] = c.g * bright;
      col[i * 3 + 2] = c.b * bright;

      size[i] = i < count * 0.014 ? 1.2 + Math.random() * 1.4 : 0.7 + Math.random() * 1.4;
      phase[i] = Math.random();
    }

    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    geo.setAttribute('aColor', new THREE.BufferAttribute(col, 3));
    geo.setAttribute('aSize', new THREE.BufferAttribute(size, 1));
    geo.setAttribute('aPhase', new THREE.BufferAttribute(phase, 1));

    const mat = new THREE.ShaderMaterial({
      uniforms: {
        uTime: { value: 0 },
        uPixelRatio: { value: Math.min(window.devicePixelRatio || 1, 2) },
        uWarp: { value: 0 },
      },
      vertexShader: STAR_VERT,
      fragmentShader: STAR_FRAG,
      transparent: true,
      depthWrite: false,
      depthTest: true,
      blending: THREE.AdditiveBlending,
    });

    this.starMat = mat;
    this.stars = new THREE.Points(geo, mat);
    this.stars.frustumCulled = false;
    this.stars.renderOrder = -5;
    this.group.add(this.stars);
    this.starCount = count;
    this.stars.geometry.setDrawRange(0, count);
  }

  buildDust() {
    const count = 520;
    const geo = new THREE.BufferGeometry();
    const pos = new Float32Array(count * 3);
    const col = new Float32Array(count * 3);
    const size = new Float32Array(count);
    const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), BAND_N);
    const v = new THREE.Vector3();
    for (let i = 0; i < count; i++) {
      const theta = Math.random() * Math.PI * 2;
      const yy = (Math.random() * 2 - 1) * 0.18;
      const rr = Math.sqrt(Math.max(0, 1 - yy * yy));
      v.set(Math.cos(theta) * rr, yy, Math.sin(theta) * rr).normalize().applyQuaternion(q);
      const radius = 1600 + Math.random() * 1900;
      pos[i * 3] = v.x * radius;
      pos[i * 3 + 1] = v.y * radius;
      pos[i * 3 + 2] = v.z * radius;
      const warm = Math.random() > 0.55;
      const c = warm ? new THREE.Color(0.42, 0.26, 0.14) : new THREE.Color(0.06, 0.18, 0.2);
      const b = 0.06 + Math.random() * 0.16;
      col[i * 3] = c.r * b;
      col[i * 3 + 1] = c.g * b;
      col[i * 3 + 2] = c.b * b;
      size[i] = 6 + Math.random() * 22;
    }
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    geo.setAttribute('aColor', new THREE.BufferAttribute(col, 3));
    geo.setAttribute('aSize', new THREE.BufferAttribute(size, 1));
    geo.setAttribute('aPhase', new THREE.BufferAttribute(new Float32Array(count), 1));

    const mat = new THREE.ShaderMaterial({
      uniforms: {
        uTime: { value: 0 },
        uPixelRatio: { value: Math.min(window.devicePixelRatio || 1, 2) },
        uWarp: { value: 0 },
      },
      vertexShader: STAR_VERT,
      fragmentShader: STAR_FRAG,
      transparent: true,
      depthWrite: false,
      depthTest: true,
      blending: THREE.AdditiveBlending,
    });
    this.dustMat = mat;
    const pts = new THREE.Points(geo, mat);
    pts.frustumCulled = false;
    pts.renderOrder = -4;
    this.group.add(pts);
  }

  buildSun() {
    this.sunPos = new THREE.Vector3(1580, 940, -2860);
    const glow = makeGlowTexture(256, 'rgba(255,255,255,0.95)', 'rgba(255,224,176,0.5)');
    const mat = new THREE.SpriteMaterial({
      map: glow,
      color: 0xffffff,
      transparent: true,
      opacity: 0.5,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      depthTest: true,
      fog: false,
    });
    this.sunHalo = new THREE.Sprite(mat);
    this.sunHalo.position.copy(this.sunPos);
    this.sunHalo.scale.setScalar(520);
    this.sunHalo.renderOrder = -3;
    this.group.add(this.sunHalo);

    const coreMat = mat.clone();
    coreMat.color = new THREE.Color(0xfff0d8);
    coreMat.opacity = 0.9;
    this.sunCore = new THREE.Sprite(coreMat);
    this.sunCore.position.copy(this.sunPos);
    this.sunCore.scale.setScalar(110);
    this.sunCore.renderOrder = -2;
    this.group.add(this.sunCore);

    const dir = this.sunPos.clone().normalize();
    this.sunDirection = dir.clone();
  }

  setQuality(quality) {
    const ratio = quality === 'ultra' ? 1 : quality === 'high' ? 1 : quality === 'balanced' ? 0.6 : 0.34;
    this.stars?.geometry.setDrawRange(0, Math.floor(this.starCount * ratio));
  }

  setPixelRatio(dpr) {
    const p = Math.min(dpr, 2);
    if (this.starMat) this.starMat.uniforms.uPixelRatio.value = p;
    if (this.dustMat) this.dustMat.uniforms.uPixelRatio.value = p;
  }

  setWarp(v) {
    if (this.starMat) this.starMat.uniforms.uWarp.value = v;
    if (this.dustMat) this.dustMat.uniforms.uWarp.value = v;
  }

  update(dt, time) {
    if (this.nebulaMat) {
      this.nebulaMat.uniforms.uTime.value = time;
      this.nebulaMat.uniforms.uAurora.value = this.aurora;
    }
    if (this.starMat) this.starMat.uniforms.uTime.value = time;
    if (this.dustMat) this.dustMat.uniforms.uTime.value = time;
    if (this.sunHalo) {
      const pulse = 1 + Math.sin(time * 0.23) * 0.015;
      this.sunHalo.scale.setScalar(760 * pulse);
      this.sunCore.scale.setScalar(150 * (1 + Math.sin(time * 0.4) * 0.03));
    }
    this.aurora = Math.max(0, this.aurora - dt * 0.08);
  }

  pulseAurora(v = 1) {
    this.aurora = Math.min(1.4, this.aurora + v);
  }
}
