/* ============================================================
   engine · post processing (bloom + grade + warp)
   ============================================================ */

import * as THREE from 'three'

const QUAD_VERT = /* glsl */ `
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = vec4(position.xy, 0.0, 1.0);
}
`

const BRIGHT_FRAG = /* glsl */ `
uniform sampler2D tDiffuse;
uniform float uThreshold;
uniform float uKnee;
varying vec2 vUv;
void main() {
  vec3 c = texture2D(tDiffuse, vUv).rgb;
  float l = max(c.r, max(c.g, c.b));
  float soft = clamp((l - uThreshold + uKnee) / (2.0 * uKnee), 0.0, 1.0);
  soft = soft * soft * (3.0 - 2.0 * soft);
  gl_FragColor = vec4(c * soft, 1.0);
}
`

const BLUR_FRAG = /* glsl */ `
uniform sampler2D tDiffuse;
uniform vec2 uStep;
varying vec2 vUv;
void main() {
  vec3 c = texture2D(tDiffuse, vUv).rgb * 0.2270270270;
  c += texture2D(tDiffuse, vUv + uStep * 1.3846153846).rgb * 0.3162162162;
  c += texture2D(tDiffuse, vUv - uStep * 1.3846153846).rgb * 0.3162162162;
  c += texture2D(tDiffuse, vUv + uStep * 3.2307692308).rgb * 0.0702702703;
  c += texture2D(tDiffuse, vUv - uStep * 3.2307692308).rgb * 0.0702702703;
  gl_FragColor = vec4(c, 1.0);
}
`

const COMPOSITE_FRAG = /* glsl */ `
uniform sampler2D tDiffuse;
uniform sampler2D tBloom0;
uniform sampler2D tBloom1;
uniform sampler2D tBloom2;
uniform sampler2D tBloom3;
uniform vec2 uResolution;
uniform float uTime;
uniform float uExposure;
uniform float uBloom;
uniform float uChroma;
uniform float uGrain;
uniform float uVignette;
uniform float uWarp;
uniform float uFlash;
uniform float uDesat;
varying vec2 vUv;

float hash(vec2 p) {
  p = fract(p * vec2(123.34, 456.21));
  p += dot(p, p + 45.32);
  return fract(p.x * p.y);
}

vec3 aces(vec3 x) {
  return clamp((x * (2.51 * x + 0.03)) / (x * (2.43 * x + 0.59) + 0.14), 0.0, 1.0);
}

void main() {
  vec2 uv = vUv;
  vec2 p = uv - 0.5;
  float aspect = uResolution.x / max(uResolution.y, 1.0);
  float r = length(p * vec2(aspect, 1.0));
  float r2 = dot(p, p);

  vec2 ca = p * r2 * uChroma * 0.010;
  vec3 base;
  base.r = texture2D(tDiffuse, uv + ca).r;
  base.g = texture2D(tDiffuse, uv).g;
  base.b = texture2D(tDiffuse, uv - ca).b;

  vec3 bloom = texture2D(tBloom0, uv).rgb * 0.36
             + texture2D(tBloom1, uv).rgb * 0.27
             + texture2D(tBloom2, uv).rgb * 0.21
             + texture2D(tBloom3, uv).rgb * 0.16;

  vec3 col = base + bloom * uBloom;

  // anamorphic hint from the brightest mip
  vec3 streak = texture2D(tBloom1, uv + vec2(0.006, 0.0)).rgb
              + texture2D(tBloom1, uv - vec2(0.006, 0.0)).rgb;
  col += streak * vec3(0.16, 0.26, 0.36) * 0.10;

  // warp tunnel
  if (uWarp > 0.001) {
    float ang = atan(p.y, p.x);
    float lane = floor((ang / 6.2831853 + 0.5) * 96.0);
    float seed = hash(vec2(lane, 7.0));
    float streakLine = pow(max(0.0, sin(ang * 96.0 + seed * 6.2831853 + uTime * 2.4)), 26.0);
    float band = smoothstep(0.02, 0.42, r) * (1.0 - smoothstep(0.78, 1.12, r));
    col += vec3(0.52, 0.82, 1.0) * streakLine * band * uWarp * 1.55;
    col += vec3(0.03, 0.10, 0.18) * uWarp * (1.0 - smoothstep(0.0, 0.95, r));
    col += vec3(0.75, 0.92, 1.0) * pow(max(0.0, 1.0 - r * 2.6), 5.0) * uWarp * 0.55;
  }

  col *= uExposure;
  col = aces(col);

  float lum = dot(col, vec3(0.2126, 0.7152, 0.0722));
  col = mix(col, vec3(lum), uDesat);

  // gamma (linear render target)
  col = pow(max(col, vec3(0.0)), vec3(1.0 / 2.2));

  // vignette
  float vig = smoothstep(1.28, 0.24, r);
  col *= mix(1.0, vig, uVignette);

  // grain
  float g = hash(uv * uResolution + fract(uTime) * 71.0) - 0.5;
  col += g * uGrain;

  col = mix(col, vec3(0.94, 0.97, 1.0), clamp(uFlash, 0.0, 1.0));

  gl_FragColor = vec4(max(col, vec3(0.0)), 1.0);
}
`

const COPY_FRAG = /* glsl */ `
uniform sampler2D tDiffuse;
varying vec2 vUv;
void main() {
  gl_FragColor = texture2D(tDiffuse, vUv);
}
`

function makeRT(w: any, h: any, { depth = false, samples = 0 }: any = {}) {
  const rt = new THREE.WebGLRenderTarget(Math.max(2, w), Math.max(2, h), {
    type: THREE.HalfFloatType,
    format: THREE.RGBAFormat,
    minFilter: THREE.LinearFilter,
    magFilter: THREE.LinearFilter,
    depthBuffer: depth,
    stencilBuffer: false,
    samples
  })
  rt.texture.generateMipmaps = false
  rt.texture.colorSpace = THREE.NoColorSpace
  return rt
}

export class Post {
  [key: string]: any
  constructor(renderer: any) {
    this.renderer = renderer
    this.scene = new THREE.Scene()
    this.camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1)
    this.quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), undefined)
    this.quad.frustumCulled = false
    this.scene.add(this.quad)

    this.black = new THREE.DataTexture(new Uint8Array([0, 0, 0, 255]), 1, 1)
    this.black.needsUpdate = true

    this.brightMat = new THREE.ShaderMaterial({
      uniforms: {
        tDiffuse: { value: null },
        uThreshold: { value: 0.82 },
        uKnee: { value: 0.18 }
      },
      vertexShader: QUAD_VERT,
      fragmentShader: BRIGHT_FRAG,
      depthTest: false,
      depthWrite: false
    })

    this.blurMat = new THREE.ShaderMaterial({
      uniforms: {
        tDiffuse: { value: null },
        uStep: { value: new THREE.Vector2() }
      },
      vertexShader: QUAD_VERT,
      fragmentShader: BLUR_FRAG,
      depthTest: false,
      depthWrite: false
    })

    this.copyMat = new THREE.ShaderMaterial({
      uniforms: { tDiffuse: { value: null } },
      vertexShader: QUAD_VERT,
      fragmentShader: COPY_FRAG,
      depthTest: false,
      depthWrite: false
    })

    this.compositeMat = new THREE.ShaderMaterial({
      uniforms: {
        tDiffuse: { value: null },
        tBloom0: { value: this.black },
        tBloom1: { value: this.black },
        tBloom2: { value: this.black },
        tBloom3: { value: this.black },
        uResolution: { value: new THREE.Vector2(1, 1) },
        uTime: { value: 0 },
        uExposure: { value: 1.04 },
        uBloom: { value: 0.44 },
        uChroma: { value: 1.0 },
        uGrain: { value: 0.02 },
        uVignette: { value: 0.78 },
        uWarp: { value: 0 },
        uFlash: { value: 0 },
        uDesat: { value: 0 }
      },
      vertexShader: QUAD_VERT,
      fragmentShader: COMPOSITE_FRAG,
      depthTest: false,
      depthWrite: false
    })

    this.levels = 4
    this.base = null
    this.bright = null
    this.bloom = []
    this.tmp = []
    this.width = 2
    this.height = 2
    this.quality = 'high'
    this.renderer.autoClear = false
  }

  setQuality(quality: any) {
    this.quality = quality
    const levels = quality === 'ultra' ? 4 : quality === 'high' ? 4 : quality === 'balanced' ? 3 : 2
    this.levels = levels
    if (this.width > 2) this.resize(this.cssW, this.cssH, this.dpr, this.scale, this.samples)
  }

  resize(cssW: any, cssH: any, dpr: any, scale: any, samples: any = 4) {
    this.cssW = cssW
    this.cssH = cssH
    this.dpr = dpr
    this.scale = scale
    this.samples = samples

    const w = Math.max(2, Math.floor(cssW * dpr * scale))
    const h = Math.max(2, Math.floor(cssH * dpr * scale))
    this.width = w
    this.height = h

    const maxSamples = Math.min(samples, this.renderer.capabilities.maxSamples || 0)
    if (this.base) this.base.dispose()
    this.base = makeRT(w, h, { depth: true, samples: maxSamples })

    const disposeAll = (arr: any) => arr.forEach((t: any) => t && t.dispose())
    disposeAll(this.bloom)
    disposeAll(this.tmp)
    disposeAll([this.bright])
    this.bloom = []
    this.tmp = []

    this.bright = makeRT(Math.floor(w / 2), Math.floor(h / 2))
    for (let i = 0; i < this.levels; i++) {
      const sw = Math.max(2, Math.floor(w / Math.pow(2, i + 1)))
      const sh = Math.max(2, Math.floor(h / Math.pow(2, i + 1)))
      this.bloom.push(makeRT(sw, sh))
      this.tmp.push(makeRT(sw, sh))
    }
    this.compositeMat.uniforms.uResolution.value.set(w, h)
  }

  pass(material: any, target: any) {
    this.quad.material = material
    this.renderer.setRenderTarget(target)
    this.renderer.render(this.scene, this.camera)
  }

  blurPass(src: any, dst: any, dirX: any, dirY: any) {
    const w = dst.width
    const h = dst.height
    this.blurMat.uniforms.tDiffuse.value = src.texture
    this.blurMat.uniforms.uStep.value.set((dirX * 1.0) / w, (dirY * 1.0) / h)
    this.pass(this.blurMat, dst)
  }

  render(scene: any, camera: any, time: any) {
    const r = this.renderer
    r.setRenderTarget(this.base)
    r.clear(true, true, true)
    r.render(scene, camera)

    this.brightMat.uniforms.tDiffuse.value = this.base.texture
    if (this.quality === 'saver') {
      this.brightMat.uniforms.uThreshold.value = 0.92
    } else {
      this.brightMat.uniforms.uThreshold.value = 0.72
    }
    this.pass(this.brightMat, this.bright)

    let src = this.bright
    for (let i = 0; i < this.levels; i++) {
      this.blurPass(src, this.tmp[i], 1, 0)
      this.blurPass(this.tmp[i], this.bloom[i], 0, 1)
      src = this.bloom[i]
    }

    const c = this.compositeMat.uniforms
    c.tDiffuse.value = this.base.texture
    c.tBloom0.value = this.bloom[0]?.texture || this.black
    c.tBloom1.value = this.bloom[1]?.texture || this.black
    c.tBloom2.value = this.bloom[2]?.texture || this.black
    c.tBloom3.value = this.bloom[3]?.texture || this.black
    c.uTime.value = time

    this.pass(this.compositeMat, null)
    r.setRenderTarget(null)
  }

  setWarp(v: any) {
    this.compositeMat.uniforms.uWarp.value = v
  }

  setFlash(v: any) {
    this.compositeMat.uniforms.uFlash.value = v
  }

  setTime(t: any) {
    this.compositeMat.uniforms.uTime.value = t
  }
}
