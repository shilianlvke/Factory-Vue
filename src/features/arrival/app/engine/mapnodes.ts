/* ============================================================
   engine · 3D 星图节点（canvas 精灵标签）
   ============================================================ */

import * as THREE from 'three'

function starfieldBackdrop(ctx: CanvasRenderingContext2D, w: number, h: number) {
  ctx.clearRect(0, 0, w, h)
}

function setFitFont(
  ctx: CanvasRenderingContext2D,
  text: string,
  weight: number,
  size: number,
  family: string,
  maxWidth: number
) {
  let current = size
  ctx.font = `${weight} ${Math.round(current)}px ${family}`
  while (current > 8 && ctx.measureText(text).width > maxWidth) {
    current -= 1
    ctx.font = `${weight} ${Math.round(current)}px ${family}`
  }
}

export function createMapNode({
  title,
  subtitle = '',
  accent = '#e0a061',
  width = 46,
  height = 19,
  danger = 0
}: any) {
  const aspect = width / height
  const canvas = document.createElement('canvas')
  canvas.width = 320
  canvas.height = Math.round(canvas.width / aspect)
  const ctx = canvas.getContext('2d')!
  const w = canvas.width
  const h = canvas.height
  starfieldBackdrop(ctx, w, h)

  const cx = h * 0.26
  const cy = h * 0.5
  const r = h * 0.13

  const glow = ctx.createRadialGradient(cx, cy, 0, cx, cy, r * 2)
  glow.addColorStop(0, `${accent}44`)
  glow.addColorStop(1, `${accent}00`)
  ctx.fillStyle = glow
  ctx.beginPath()
  ctx.arc(cx, cy, r * 2, 0, Math.PI * 2)
  ctx.fill()

  ctx.strokeStyle = `${accent}bb`
  ctx.lineWidth = Math.max(2, h * 0.016)
  ctx.beginPath()
  ctx.arc(cx, cy, r, 0, Math.PI * 2)
  ctx.stroke()

  ctx.strokeStyle = `${accent}44`
  ctx.lineWidth = Math.max(1, h * 0.008)
  ctx.beginPath()
  ctx.arc(cx, cy, r * 1.7, 0, Math.PI * 2)
  ctx.stroke()

  ctx.fillStyle = accent
  ctx.beginPath()
  ctx.arc(cx, cy, r * 0.26, 0, Math.PI * 2)
  ctx.fill()

  const tx = h * 0.52
  const textWidth = w - tx - h * 0.06
  ctx.textAlign = 'left'
  ctx.textBaseline = 'middle'
  ctx.fillStyle = '#fff4e2'
  setFitFont(ctx, String(title), 600, h * 0.27, '"JetBrains Mono", monospace', textWidth)
  ctx.fillText(title, tx, cy - (subtitle ? h * 0.14 : 0))

  if (subtitle) {
    ctx.fillStyle = 'rgba(219,226,231,0.94)'
    setFitFont(ctx, String(subtitle), 500, h * 0.125, '"Noto Sans SC", sans-serif', textWidth)
    ctx.fillText(subtitle, tx, cy + h * 0.2)
  }

  if (danger > 0) {
    for (let i = 0; i < danger; i++) {
      ctx.fillStyle = danger >= 3 ? '#e0715c' : danger === 2 ? '#e0b061' : '#8adbe6'
      ctx.beginPath()
      ctx.arc(w - h * 0.1 - i * h * 0.065, h * 0.16, h * 0.022, 0, Math.PI * 2)
      ctx.fill()
    }
  }

  const texture = new THREE.CanvasTexture(canvas)
  texture.anisotropy = 4
  const material = new THREE.SpriteMaterial({
    map: texture,
    transparent: true,
    depthWrite: false,
    depthTest: true,
    blending: THREE.AdditiveBlending,
    alphaTest: 0.05
  })
  const sprite = new THREE.Sprite(material)
  sprite.scale.set(width, height, 1)
  sprite.userData.canvasTexture = texture
  return sprite
}

export function createGlowSprite(color = '#e0a061', size = 46) {
  const canvas = document.createElement('canvas')
  canvas.width = 256
  canvas.height = 256
  const ctx = canvas.getContext('2d')!
  const g = ctx.createRadialGradient(128, 128, 4, 128, 128, 128)
  g.addColorStop(0, '#fff6e6')
  g.addColorStop(0.25, `${color}`)
  g.addColorStop(0.55, `${color}66`)
  g.addColorStop(1, `${color}00`)
  ctx.fillStyle = g
  ctx.beginPath()
  ctx.arc(128, 128, 128, 0, Math.PI * 2)
  ctx.fill()
  const texture = new THREE.CanvasTexture(canvas)
  const material = new THREE.SpriteMaterial({
    map: texture,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending
  })
  const sprite = new THREE.Sprite(material)
  sprite.scale.set(size, size, 1)
  sprite.userData.canvasTexture = texture
  return sprite
}

export function createTagSprite(text: any, color = '#e0a061', width = 11, height = 5.5) {
  const canvas = document.createElement('canvas')
  canvas.width = 256
  canvas.height = 128
  const ctx = canvas.getContext('2d')!
  ctx.clearRect(0, 0, 256, 128)
  ctx.fillStyle = color
  ctx.font = `600 62px "JetBrains Mono", monospace`
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  ctx.fillText(String(text), 128, 66)
  const texture = new THREE.CanvasTexture(canvas)
  const material = new THREE.SpriteMaterial({ map: texture, transparent: true, depthWrite: false })
  const sprite = new THREE.Sprite(material)
  sprite.scale.set(width, height, 1)
  sprite.userData.canvasTexture = texture
  return sprite
}

export function disposeSprite(sprite: any) {
  const texture = sprite?.userData?.canvasTexture
  if (texture) texture.dispose()
  sprite?.material?.dispose?.()
}
