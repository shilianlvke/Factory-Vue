/* ============================================================
   ui · shared components
   ============================================================ */

import { escapeHTML } from '../state'
import { PLANET_TYPES, MOD_LABELS } from '../data'
import { getDomRoot } from '../dom'

const planetById = (id: any) => PLANET_TYPES.find((p: any) => p.id === id) || PLANET_TYPES[0]

/* ---------- icons ---------- */

const ICONS = {
  arrow: '<path d="M4 12h15M13 5l7 7-7 7"/>',
  back: '<path d="M20 12H5M11 5l-7 7 7 7"/>',
  chevron: '<path d="M9 5l7 7-7 7"/>',
  chevronDown: '<path d="M5 9l7 7 7-7"/>',
  check: '<path d="M4.5 12.5l5 5L20 6.8"/>',
  close: '<path d="M6 6l12 12M18 6L6 18"/>',
  play: '<path d="M8 5.5l11 6.5-11 6.5z"/>',
  orbit:
    '<circle cx="12" cy="12" r="3.2"/><ellipse cx="12" cy="12" rx="9.4" ry="4.2" transform="rotate(-28 12 12)"/><circle cx="20" cy="8" r="1.1" fill="currentColor" stroke="none"/>',
  planet:
    '<circle cx="12" cy="12" r="6.4"/><path d="M5 9.5c3.4 1.2 9.2 1.2 13.6-.4"/><path d="M6 15.6c3.4-1.2 8.8-1.2 12.2.2"/>',
  archive: '<path d="M4 7.5h16v12H4z"/><path d="M4 7.5l2-3h12l2 3"/><path d="M9.5 11.5h5"/>',
  settings:
    '<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .34 1.87l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.7 1.7 0 0 0-1.87-.34 1.7 1.7 0 0 0-1.03 1.56V21a2 2 0 1 1-4 0v-.09a1.7 1.7 0 0 0-1.11-1.56 1.7 1.7 0 0 0-1.87.34l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06A1.7 1.7 0 0 0 4.6 15a1.7 1.7 0 0 0-1.56-1.03H3a2 2 0 1 1 0-4h.09A1.7 1.7 0 0 0 4.65 8.9a1.7 1.7 0 0 0-.34-1.87l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06A1.7 1.7 0 0 0 9 4.6a1.7 1.7 0 0 0 1.03-1.56V3a2 2 0 1 1 4 0v.09A1.7 1.7 0 0 0 15.1 4.65a1.7 1.7 0 0 0 1.87-.34l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.7 1.7 0 0 0-.34 1.87V9c.26.62.86 1.03 1.54 1.03H21a2 2 0 1 1 0 4h-.09a1.7 1.7 0 0 0-1.51.97z"/>',
  logout: '<path d="M10 4H5v16h5"/><path d="M14 8l4 4-4 4M9 12h9"/>',
  upload: '<path d="M12 16V4M7 9l5-5 5 5"/><path d="M4 16v3.5h16V16"/>',
  shuffle:
    '<path d="M3 7h3.5c4 0 6 10 10 10H21"/><path d="M17 4l4 4-4 4"/><path d="M3 17h3.5c1.4 0 2.6-1.2 3.7-2.7"/><path d="M17 20l4-4-4-4"/>',
  lock: '<rect x="5" y="10" width="14" height="10" rx="1.5"/><path d="M8 10V7a4 4 0 0 1 8 0v3"/>',
  globe:
    '<circle cx="12" cy="12" r="9"/><path d="M3.5 9h17M3.5 15h17"/><path d="M12 3c2.6 2.4 4 5.5 4 9s-1.4 6.6-4 9c-2.6-2.4-4-5.5-4-9s1.4-6.6 4-9z"/>',
  signal: '<path d="M4 20V9M9 20V4M14 20v-7M19 20V7"/>',
  wifi: '<path d="M4 9.5a12 12 0 0 1 16 0M7 13a8 8 0 0 1 10 0M10 16.5a3.5 3.5 0 0 1 4 0"/><circle cx="12" cy="20" r="0.8" fill="currentColor" stroke="none"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  minus: '<path d="M5 12h14"/>',
  trash: '<path d="M4 7h16M9 7V4h6v3M7 7l1 13h8l1-13"/><path d="M10 11v5M14 11v5"/>',
  clock: '<circle cx="12" cy="12" r="8.5"/><path d="M12 7.5V12l3 2"/>',
  volume: '<path d="M4 9.5h4L13 5v14l-5-4.5H4z"/><path d="M16 9a4 4 0 0 1 0 6M18.5 6.5a8 8 0 0 1 0 11"/>',
  mute: '<path d="M4 9.5h4L13 5v14l-5-4.5H4z"/><path d="M16 9l5 6M21 9l-5 6"/>',
  monitor: '<rect x="3" y="4" width="18" height="12" rx="1"/><path d="M8 20h8M12 16v4"/>',
  refresh:
    '<path d="M20 11a8 8 0 0 0-14-4.5L3.5 9"/><path d="M3.5 4v5h5"/><path d="M4 13a8 8 0 0 0 14 4.5l2.5-2.5"/><path d="M20.5 20v-5h-5"/>',
  user: '<circle cx="12" cy="8" r="4"/><path d="M4 21c0-4.4 3.6-7 8-7s8 2.6 8 7"/>',
  shield: '<path d="M12 3l8 3v6c0 5-3.4 8.2-8 9-4.6-.8-8-4-8-9V6z"/><path d="M8.5 12l2.5 2.5 4.5-5"/>',
  compass: '<circle cx="12" cy="12" r="9"/><path d="M15.5 8.5l-2 5-5 2 2-5z"/>',
  industry: '<path d="M3 20V9l5 3V9l5 3V6l8 5v9z"/><path d="M6 16h2M11 16h2M16 16h2"/>',
  spark: '<path d="M12 3l1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8z"/>',
  ship: '<path d="M3 12l18-7-7 18-3-8z"/><path d="M11 15l4-4"/>',
  comet: '<circle cx="7" cy="7" r="2.2"/><path d="M9 9l11 11M11 7l7 5M7 11l5 7"/>',
  meteor: '<path d="M4 4l8 8M9 3l6 6M3 9l5 5"/><circle cx="17" cy="17" r="3"/>',
  flare:
    '<circle cx="12" cy="12" r="4"/><path d="M12 2v3M12 19v3M2 12h3M19 12h3M5 5l2 2M17 17l2 2M19 5l-2 2M7 17l-2 2"/>',
  eclipse: '<circle cx="12" cy="12" r="8"/><path d="M16 18a7 7 0 0 0 0-12"/><path d="M20 4l-2 2"/>',
  swarm: '<path d="M4 8h4M3 12h6M5 16h4"/><path d="M15 7l5 2-5 2zM13 14l5 2-5 2z"/>',
  aurora: '<path d="M3 15c4-7 8-8 18-7"/><path d="M3 19c5-5 10-5 18-3"/><path d="M4 11c4-4 8-4 14-2"/>',
  alert: '<path d="M12 4l9 16H3z"/><path d="M12 9v5M12 17h.01"/>',
  info: '<circle cx="12" cy="12" r="9"/><path d="M12 11v5M12 8h.01"/>',
  eye: '<path d="M2.5 12s3.5-6 9.5-6 9.5 6 9.5 6-3.5 6-9.5 6-9.5-6-9.5-6z"/><circle cx="12" cy="12" r="2.6"/>',
  eyeOff:
    '<path d="M3 3l18 18"/><path d="M10.6 6.2A10 10 0 0 1 12 6c6 0 9.5 6 9.5 6a16 16 0 0 1-3.2 3.8M6.2 7.6A16 16 0 0 0 2.5 12s3.5 6 9.5 6a10 10 0 0 0 4-.8"/><path d="M9.9 9.9a3 3 0 0 0 4.2 4.2"/>',
  edit: '<path d="M4 20h4L20 8l-4-4L4 16z"/><path d="M14 6l4 4"/>',
  database:
    '<ellipse cx="12" cy="6" rx="8" ry="3"/><path d="M4 6v12c0 1.7 3.6 3 8 3s8-1.3 8-3V6"/><path d="M4 12c0 1.7 3.6 3 8 3s8-1.3 8-3"/>',
  terminal: '<rect x="3" y="4" width="18" height="16" rx="1.5"/><path d="M7 9l3 3-3 3M13 15h4"/>',
  power: '<path d="M12 3v9"/><path d="M7 6.5a8 8 0 1 0 10 0"/>',
  grid: '<rect x="4" y="4" width="7" height="7"/><rect x="13" y="4" width="7" height="7"/><rect x="4" y="13" width="7" height="7"/><rect x="13" y="13" width="7" height="7"/>',
  chevronLeft: '<path d="M15 5l-7 7 7 7"/>'
}

export function icon(name: any, size: any = 16, cls: any = '') {
  const inner = (ICONS as Record<string, string>)[name] || ICONS.info
  return `<svg class="ico ${cls}" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${inner}</svg>`
}

export function orbitMark(size: any = 18, cls: any = '') {
  return `<svg class="mark ${cls}" width="${size}" height="${size}" viewBox="0 0 32 32" fill="none" aria-hidden="true">
    <circle cx="16" cy="16" r="4.6" stroke="currentColor" stroke-width="1.2"/>
    <ellipse cx="16" cy="16" rx="13" ry="5" transform="rotate(-24 16 16)" stroke="currentColor" stroke-width="1.1" opacity=".7"/>
    <circle cx="27" cy="10.5" r="1.5" fill="currentColor"/>
    <circle cx="5.5" cy="22" r="1" fill="currentColor" opacity=".6"/>
  </svg>`
}

/* ---------- planet artwork ---------- */

function hashString(str: any) {
  let h = 2166136261
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i)
    h = Math.imul(h, 16777619)
  }
  return h >>> 0
}

function mulberry(seed: any) {
  let a = seed >>> 0
  return function () {
    a |= 0
    a = (a + 0x6d2b79f5) | 0
    let t = Math.imul(a ^ (a >>> 15), 1 | a)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

function hexToRgb(hex: any) {
  const h = hex.replace('#', '')
  const v =
    h.length === 3
      ? h
          .split('')
          .map((c: any) => c + c)
          .join('')
      : h
  return [parseInt(v.slice(0, 2), 16), parseInt(v.slice(2, 4), 16), parseInt(v.slice(4, 6), 16)]
}

function mix(hexA: any, hexB: any, t: any) {
  const a = hexToRgb(hexA)
  const b = hexToRgb(hexB)
  const c = a.map((v: any, i: any) => Math.round(v + (b[i]! - v) * t))
  return `rgb(${c[0]!},${c[1]!},${c[2]!})`
}

function rgba(hex: any, a: any) {
  const [r, g, b] = hexToRgb(hex)
  return `rgba(${r},${g},${b},${a})`
}

export function drawPlanet(canvas: any, type: any, size: any = 96) {
  const dpr = Math.min(2, window.devicePixelRatio || 1)
  canvas.width = Math.round(size * dpr)
  canvas.height = Math.round(size * dpr)
  canvas.style.width = `${size}px`
  canvas.style.height = `${size}px`
  const ctx = canvas.getContext('2d')!
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
  ctx.clearRect(0, 0, size, size)

  const cx = size / 2
  const cy = size / 2
  const r = size / 2 - 1
  const c = type.colors
  const rand = mulberry(hashString(type.id))
  const id = type.id

  ctx.save()
  ctx.beginPath()
  ctx.arc(cx, cy, r, 0, Math.PI * 2)
  ctx.clip()

  // base sphere
  const base = ctx.createRadialGradient(cx - r * 0.34, cy - r * 0.38, r * 0.05, cx, cy, r * 1.18)
  base.addColorStop(0, id === 'gas' ? c.high : mix(c.ocean, c.land, 0.3))
  base.addColorStop(0.55, id === 'gas' ? c.land : c.ocean)
  base.addColorStop(1, mix(c.ocean, '#04060a', 0.55))
  ctx.fillStyle = base
  ctx.fillRect(0, 0, size, size)

  if (id === 'gas') {
    for (let i = 0; i < 9; i++) {
      const y = cy - r + (i / 9) * r * 2 + (rand() - 0.5) * r * 0.08
      const h = r * (0.09 + rand() * 0.12)
      const col = mix(c.ocean, i % 2 ? c.high : c.land, 0.2 + rand() * 0.55)
      ctx.globalAlpha = 0.58
      ctx.fillStyle = col
      ctx.beginPath()
      ctx.ellipse(cx + (rand() - 0.5) * r * 0.2, y, r * 1.15, h, 0, 0, Math.PI * 2)
      ctx.fill()
      ctx.globalAlpha = 1
    }
    ctx.fillStyle = rgba(c.ice, 0.8)
    ctx.beginPath()
    ctx.ellipse(cx + r * 0.28, cy + r * 0.18, r * 0.28, r * 0.14, -0.3, 0, Math.PI * 2)
    ctx.fill()
  } else if (id === 'cryo') {
    for (let i = 0; i < 16; i++) {
      ctx.strokeStyle = rgba(i % 2 ? c.ocean : '#ffffff', 0.25 + rand() * 0.4)
      ctx.lineWidth = size * (0.006 + rand() * 0.012)
      ctx.beginPath()
      let x = cx + (rand() - 0.5) * r * 1.7
      let y = cy + (rand() - 0.5) * r * 1.7
      ctx.moveTo(x, y)
      for (let j = 0; j < 4; j++) {
        x += (rand() - 0.5) * r * 0.55
        y += (rand() - 0.3) * r * 0.4
        ctx.lineTo(x, y)
      }
      ctx.stroke()
    }
    ctx.fillStyle = rgba('#ffffff', 0.28)
    ctx.beginPath()
    ctx.ellipse(cx, cy - r * 0.55, r * 0.85, r * 0.3, 0, 0, Math.PI * 2)
    ctx.fill()
  } else if (id === 'volcanic') {
    for (let i = 0; i < 12; i++) {
      ctx.strokeStyle = rgba(i % 3 ? '#ff7a3c' : '#ffc06a', 0.55 + rand() * 0.4)
      ctx.lineWidth = size * (0.008 + rand() * 0.02)
      ctx.shadowColor = '#ff7a3c'
      ctx.shadowBlur = size * 0.05
      ctx.beginPath()
      let x = cx + (rand() - 0.5) * r * 1.8
      let y = cy + (rand() - 0.5) * r * 1.8
      ctx.moveTo(x, y)
      for (let j = 0; j < 3; j++) {
        x += (rand() - 0.5) * r * 0.45
        y += (rand() - 0.4) * r * 0.5
        ctx.lineTo(x, y)
      }
      ctx.stroke()
    }
    ctx.shadowBlur = 0
  } else if (id === 'crystal') {
    for (let i = 0; i < 12; i++) {
      const a = rand() * Math.PI * 2
      const rad = rand() * r * 0.95
      const x = cx + Math.cos(a) * rad
      const y = cy + Math.sin(a) * rad
      const s = r * (0.12 + rand() * 0.25)
      ctx.fillStyle = rgba(i % 3 === 0 ? c.high : i % 3 === 1 ? c.land : c.atmo, 0.16 + rand() * 0.3)
      ctx.beginPath()
      ctx.moveTo(x, y - s)
      ctx.lineTo(x + s * 0.8, y + s * 0.4)
      ctx.lineTo(x - s * 0.7, y + s * 0.6)
      ctx.closePath()
      ctx.fill()
    }
  } else if (id === 'relic') {
    ctx.strokeStyle = rgba(c.atmo, 0.35)
    ctx.lineWidth = size * 0.006
    for (let i = -3; i <= 3; i++) {
      ctx.beginPath()
      ctx.ellipse(cx, cy, r * 0.9, r * (0.25 + Math.abs(i) * 0.1), i * 0.12, 0, Math.PI * 2)
      ctx.stroke()
    }
    ctx.strokeStyle = rgba(c.atmo, 0.55)
    ctx.lineWidth = size * 0.012
    ctx.beginPath()
    ctx.arc(cx, cy, r * 0.62, -0.6, 1.8)
    ctx.stroke()
  } else {
    // terrestrial continents
    const blobs = id === 'pelagic' ? 7 : id === 'arid' ? 9 : 11
    for (let i = 0; i < blobs; i++) {
      const a = rand() * Math.PI * 2
      const dist = Math.pow(rand(), 0.7) * r * 0.78
      const x = cx + Math.cos(a) * dist
      const y = cy + Math.sin(a) * dist * 0.82
      const s = r * (0.14 + rand() * 0.32)
      const grad = ctx.createRadialGradient(x - s * 0.3, y - s * 0.3, 0, x, y, s * 1.3)
      grad.addColorStop(0, mix(c.land, c.high, 0.35 + rand() * 0.3))
      grad.addColorStop(0.7, c.land)
      grad.addColorStop(1, mix(c.land, c.ocean, 0.65))
      ctx.fillStyle = grad
      ctx.beginPath()
      const pts = 7 + Math.floor(rand() * 4)
      for (let j = 0; j < pts; j++) {
        const aa = (j / pts) * Math.PI * 2
        const rr = s * (0.6 + rand() * 0.6)
        const px = x + Math.cos(aa) * rr
        const py = y + Math.sin(aa) * rr * 0.8
        if (j === 0) ctx.moveTo(px, py)
        else ctx.lineTo(px, py)
      }
      ctx.closePath()
      ctx.fill()
    }
    // ice caps
    const cap = ctx.createLinearGradient(0, 0, 0, size)
    cap.addColorStop(0, rgba(c.ice, 0.92))
    cap.addColorStop(0.17, rgba(c.ice, 0.35))
    cap.addColorStop(0.3, rgba(c.ice, 0))
    cap.addColorStop(0.72, rgba(c.ice, 0))
    cap.addColorStop(0.86, rgba(c.ice, 0.4))
    cap.addColorStop(1, rgba(c.ice, 0.9))
    ctx.fillStyle = cap
    ctx.fillRect(0, 0, size, size)

    // clouds
    for (let i = 0; i < 5; i++) {
      const y = cy + (rand() - 0.5) * r * 1.5
      ctx.strokeStyle = rgba(c.cloud, 0.08 + rand() * 0.14)
      ctx.lineWidth = size * (0.02 + rand() * 0.04)
      ctx.beginPath()
      ctx.ellipse(cx + (rand() - 0.5) * r * 0.4, y, r * (0.5 + rand() * 0.5), r * 0.08, 0.05, 0, Math.PI * 2)
      ctx.stroke()
    }
  }

  // terminator / sphere shading
  const shade = ctx.createRadialGradient(cx - r * 0.36, cy - r * 0.4, r * 0.18, cx + r * 0.25, cy + r * 0.3, r * 1.3)
  shade.addColorStop(0, 'rgba(255,255,255,0.06)')
  shade.addColorStop(0.48, 'rgba(0,0,0,0)')
  shade.addColorStop(0.82, 'rgba(1,3,6,0.5)')
  shade.addColorStop(1, 'rgba(1,3,6,0.92)')
  ctx.fillStyle = shade
  ctx.fillRect(0, 0, size, size)

  // rim light
  ctx.globalCompositeOperation = 'lighter'
  ctx.strokeStyle = rgba(c.atmo, 0.55)
  ctx.lineWidth = size * 0.012
  ctx.beginPath()
  ctx.arc(cx - 0.5, cy - 0.5, r - 1, Math.PI * 0.78, Math.PI * 1.72)
  ctx.stroke()
  ctx.globalCompositeOperation = 'source-over'

  // specular
  const spec = ctx.createRadialGradient(cx - r * 0.4, cy - r * 0.42, 0, cx - r * 0.4, cy - r * 0.42, r * 0.4)
  spec.addColorStop(0, 'rgba(255,255,255,0.22)')
  spec.addColorStop(1, 'rgba(255,255,255,0)')
  ctx.fillStyle = spec
  ctx.fillRect(0, 0, size, size)

  ctx.restore()

  // atmosphere halo
  ctx.save()
  ctx.globalCompositeOperation = 'lighter'
  const halo = ctx.createRadialGradient(cx, cy, r * 0.9, cx, cy, r * 1.14)
  halo.addColorStop(0, 'rgba(0,0,0,0)')
  halo.addColorStop(0.55, rgba(c.atmo, 0.16))
  halo.addColorStop(1, 'rgba(0,0,0,0)')
  ctx.fillStyle = halo
  ctx.fillRect(0, 0, size, size)
  ctx.restore()

  return canvas
}

function drawSigil(canvas: any, index: any, size: any) {
  const dpr = Math.min(2, window.devicePixelRatio || 1)
  canvas.width = Math.round(size * dpr)
  canvas.height = Math.round(size * dpr)
  canvas.style.width = `${size}px`
  canvas.style.height = `${size}px`
  const ctx = canvas.getContext('2d')!
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
  const palettes = [
    ['#0c1720', '#e0a061', '#6fd6e6'],
    ['#101a22', '#8adbe6', '#e0a061'],
    ['#171323', '#a99ad6', '#8adbe6'],
    ['#121a17', '#9ccf8d', '#e0a061'],
    ['#1a1418', '#e07a70', '#ffc98d'],
    ['#0d141c', '#d8e4ec', '#e0a061']
  ]
  const p = palettes[(index - 1) % palettes.length]!
  const g = ctx.createRadialGradient(size * 0.32, size * 0.28, 0, size * 0.5, size * 0.5, size * 0.8)
  g.addColorStop(0, p[0]!)
  g.addColorStop(0.7, mix(p[0]!, '#05080c', 0.5))
  g.addColorStop(1, '#05080c')
  ctx.fillStyle = g
  ctx.fillRect(0, 0, size, size)

  ctx.save()
  ctx.translate(size / 2, size / 2)
  ctx.rotate(index * 0.5)
  ctx.strokeStyle = rgba(p[1]!, 0.75)
  ctx.lineWidth = Math.max(1, size * 0.012)
  ctx.beginPath()
  ctx.ellipse(0, 0, size * 0.32, size * 0.14, 0, 0, Math.PI * 2)
  ctx.stroke()
  ctx.strokeStyle = rgba(p[2]!, 0.5)
  ctx.beginPath()
  ctx.ellipse(0, 0, size * 0.22, size * 0.34, 0.6, 0, Math.PI * 2)
  ctx.stroke()
  ctx.fillStyle = rgba(p[1]!, 0.9)
  ctx.beginPath()
  ctx.arc(-size * 0.28, -size * 0.06, size * 0.035, 0, Math.PI * 2)
  ctx.fill()
  ctx.fillStyle = rgba(p[2]!, 0.85)
  ctx.beginPath()
  ctx.arc(size * 0.17, size * 0.2, size * 0.026, 0, Math.PI * 2)
  ctx.fill()
  ctx.strokeStyle = rgba('#ffffff', 0.16)
  ctx.beginPath()
  ctx.arc(0, 0, size * 0.4, -0.4, 1.4)
  ctx.stroke()
  ctx.restore()

  const shade = ctx.createRadialGradient(size * 0.5, size * 0.4, size * 0.1, size * 0.5, size * 0.55, size * 0.75)
  shade.addColorStop(0, 'rgba(0,0,0,0)')
  shade.addColorStop(1, 'rgba(0,0,0,0.55)')
  ctx.fillStyle = shade
  ctx.fillRect(0, 0, size, size)
}

/** 把程序化徽记导出为服务端可接受的头像 data URL。 */
export function sigilDataUrl(value: any, size: any = 192) {
  const match = /sigil-(\d+)/.exec(String(value || ''))
  const index = match ? Number(match[1]) : 1
  const canvas = document.createElement('canvas')
  drawSigil(canvas, index, size)
  return canvas.toDataURL('image/jpeg', 0.9)
}

export function drawOrb(canvas: any, colorHex: any = '#e0a061', seedStr: any = 'origin', size: any = 96) {
  const dpr = Math.min(2, window.devicePixelRatio || 1)
  canvas.width = Math.round(size * dpr)
  canvas.height = Math.round(size * dpr)
  canvas.style.width = `${size}px`
  canvas.style.height = `${size}px`
  const ctx = canvas.getContext('2d')!
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
  ctx.clearRect(0, 0, size, size)
  const rand = mulberry(hashString(seedStr))
  const cx = size / 2
  const cy = size / 2
  const r = size * 0.31

  // outer glow
  const glow = ctx.createRadialGradient(cx, cy, r * 0.7, cx, cy, size * 0.5)
  glow.addColorStop(0, rgba(colorHex, 0.22))
  glow.addColorStop(0.55, rgba(colorHex, 0.06))
  glow.addColorStop(1, 'rgba(0,0,0,0)')
  ctx.fillStyle = glow
  ctx.fillRect(0, 0, size, size)

  // orbit ring behind
  ctx.save()
  ctx.translate(cx, cy)
  ctx.rotate(-0.36)
  ctx.strokeStyle = rgba(colorHex, 0.4)
  ctx.lineWidth = Math.max(0.7, size * 0.008)
  ctx.beginPath()
  ctx.ellipse(0, 0, r * 1.62, r * 0.5, 0, 0, Math.PI * 2)
  ctx.stroke()
  ctx.strokeStyle = 'rgba(255,255,255,0.12)'
  ctx.lineWidth = Math.max(0.6, size * 0.004)
  ctx.beginPath()
  ctx.ellipse(0, 0, r * 1.84, r * 0.58, 0.12, 0, Math.PI * 2)
  ctx.stroke()
  ctx.restore()

  // sphere
  const base = ctx.createRadialGradient(cx - r * 0.36, cy - r * 0.4, r * 0.06, cx, cy, r * 1.15)
  base.addColorStop(0, mix(colorHex, '#ffffff', 0.34))
  base.addColorStop(0.36, colorHex)
  base.addColorStop(0.78, mix(colorHex, '#05080c', 0.66))
  base.addColorStop(1, '#04070b')
  ctx.beginPath()
  ctx.arc(cx, cy, r, 0, Math.PI * 2)
  ctx.fillStyle = base
  ctx.fill()

  // surface swirls
  ctx.save()
  ctx.beginPath()
  ctx.arc(cx, cy, r, 0, Math.PI * 2)
  ctx.clip()
  for (let i = 0; i < 7; i++) {
    ctx.strokeStyle = mix(colorHex, i % 2 ? '#ffffff' : '#05080c', 0.25)
    ctx.globalAlpha = 0.2 + rand() * 0.3
    ctx.lineWidth = Math.max(0.7, size * (0.006 + rand() * 0.012))
    ctx.beginPath()
    const y0 = cy - r + rand() * r * 2
    ctx.ellipse(
      cx + (rand() - 0.5) * r * 0.5,
      y0,
      r * (0.7 + rand() * 0.45),
      r * 0.12,
      (rand() - 0.5) * 0.5,
      0,
      Math.PI * 2
    )
    ctx.stroke()
  }
  ctx.globalAlpha = 1
  // particles
  for (let i = 0; i < 26; i++) {
    const a = rand() * Math.PI * 2
    const d = Math.sqrt(rand()) * r * 0.92
    ctx.fillStyle = `rgba(255,255,255,${0.18 + rand() * 0.5})`
    ctx.fillRect(cx + Math.cos(a) * d, cy + Math.sin(a) * d, size * 0.006, size * 0.006)
  }
  ctx.restore()

  // rim
  ctx.save()
  ctx.globalCompositeOperation = 'lighter'
  ctx.strokeStyle = rgba(colorHex, 0.55)
  ctx.lineWidth = Math.max(0.8, size * 0.01)
  ctx.beginPath()
  ctx.arc(cx, cy, r - 0.5, Math.PI * 0.72, Math.PI * 1.62)
  ctx.stroke()
  ctx.restore()

  // front half of ring
  ctx.save()
  ctx.translate(cx, cy)
  ctx.rotate(-0.36)
  ctx.beginPath()
  ctx.ellipse(0, 0, r * 1.62, r * 0.5, 0, 0.08, Math.PI - 0.08)
  ctx.strokeStyle = rgba(colorHex, 0.6)
  ctx.lineWidth = Math.max(0.7, size * 0.009)
  ctx.stroke()
  ctx.restore()

  // core glint
  const core = ctx.createRadialGradient(cx - r * 0.3, cy - r * 0.34, 0, cx - r * 0.3, cy - r * 0.34, r * 0.55)
  core.addColorStop(0, 'rgba(255,255,255,0.28)')
  core.addColorStop(1, 'rgba(255,255,255,0)')
  ctx.fillStyle = core
  ctx.beginPath()
  ctx.arc(cx, cy, r, 0, Math.PI * 2)
  ctx.fill()
}

/* ---------- hydration ---------- */

export function hydrateAvatars(root: any = document) {
  root.querySelectorAll('[data-avatar]').forEach((slot: any) => {
    if (slot.dataset.hydrated) return
    slot.dataset.hydrated = '1'
    const value = slot.dataset.avatar || ''
    const size = Number(slot.dataset.size || 48)
    const isImg = value.startsWith('data:image') || value.startsWith('blob:')
    if (isImg) {
      const img = document.createElement('img')
      img.src = value
      img.alt = ''
      slot.appendChild(img)
    } else {
      const m = /sigil-(\d+)/.exec(value)
      const canvas = document.createElement('canvas')
      drawSigil(canvas, m ? Number(m[1]) : 1, size)
      slot.appendChild(canvas)
    }
  })
}

export function hydratePlanets(root: any = document) {
  root.querySelectorAll('[data-planet-slot]').forEach((slot: any) => {
    if (slot.dataset.hydrated) return
    slot.dataset.hydrated = '1'
    const type = planetById(slot.dataset.planetSlot)
    const size = Number(slot.dataset.size || 64)
    const canvas = document.createElement('canvas')
    drawPlanet(canvas, type, size)
    slot.appendChild(canvas)
  })
}

export function avatarSlot(profile: any, size: any = 48, cls: any = '') {
  const value = profile?.avatar || 'sigil-1'
  const isImg = value.startsWith('data:image') || value.startsWith('blob:')
  return `<span class="avatar ${cls}" data-avatar="${escapeHTML(value)}" data-size="${size}" style="width:${size}px;height:${size}px">${
    isImg ? `<img src="${escapeHTML(value)}" alt="">` : ''
  }</span>`
}

export function planetSlot(typeId: any, size: any = 64, cls: any = '') {
  return `<span class="planet-art ${cls}" data-planet-slot="${escapeHTML(typeId)}" data-size="${size}" style="width:${size}px;height:${size}px"></span>`
}

/* ---------- toasts ---------- */

export function toast({ title, kicker = '', desc = '', tone = '', icon: ic = 'info', duration = 7000 }: any = {}) {
  const root = getDomRoot()?.querySelector('#toasts')
  if (!root) return
  const el: any = document.createElement('div')
  el.className = `toast ${tone ? `is-${tone}` : ''}`
  el.innerHTML = `
    <span class="toast-ico">${icon(ic, 14)}</span>
    <div>
      <div class="toast-title">${kicker ? `<span>${escapeHTML(kicker)}</span>` : ''}<b>${escapeHTML(title || '')}</b></div>
      ${desc ? `<p class="toast-desc">${escapeHTML(desc)}</p>` : ''}
    </div>
    <button class="toast-close" type="button" aria-label="关闭">${icon('close', 12)}</button>
    <span class="toast-progress" style="animation-duration:${duration}ms"></span>
  `
  root.appendChild(el)
  const close = () => {
    el.classList.add('is-out')
    setTimeout(() => el.remove(), 360)
  }
  el.querySelector('.toast-close').addEventListener('click', close)
  setTimeout(close, duration)
  while (root.children.length > 3) root.firstElementChild.remove()
}

/* ---------- modals ---------- */

let activeModal: any = null

export function closeModal() {
  if (!activeModal) return
  const m = activeModal
  activeModal = null
  m.root.classList.remove('is-open')
  document.removeEventListener('keydown', m.onKey)
  setTimeout(() => {
    if (!activeModal) m.root.innerHTML = ''
  }, 320)
  m.onClose?.()
  m.returnFocus?.focus?.()
}

export function openModal({
  title,
  sub = '',
  body = '',
  foot = '',
  wide = false,
  onReady,
  onClose,
  initialFocus
}: any = {}) {
  closeModal()
  const root = getDomRoot()?.querySelector('#modal-root')
  if (!root) return null
  root.innerHTML = `
    <div class="modal-backdrop" data-close="1"></div>
    <section class="modal ${wide ? 'is-wide' : ''}" role="dialog" aria-modal="true" aria-label="${escapeHTML(title || '对话框')}">
      <header class="modal-head">
        <div>
          <h2>${escapeHTML(title || '')}</h2>
          ${sub ? `<div class="sub">${escapeHTML(sub)}</div>` : ''}
        </div>
        <button class="icon-btn is-quiet" type="button" data-close="1" aria-label="关闭">${icon('close', 16)}</button>
      </header>
      <div class="modal-body">${body}</div>
      ${foot ? `<footer class="modal-foot">${foot}</footer>` : ''}
    </section>
  `
  root.classList.add('is-open')

  const onKey = (e: any) => {
    if (e.key === 'Escape') {
      e.preventDefault()
      closeModal()
    }
    if (e.key === 'Tab') {
      const els = root.querySelectorAll('button, [href], input, select, textarea, [tabindex]:not([tabindex="-1"])')
      if (!els.length) return
      const first = els[0]
      const last = els[els.length - 1]
      const activeRoot = getDomRoot() || document
      if (e.shiftKey && activeRoot.activeElement === first) {
        e.preventDefault()
        last.focus()
      } else if (!e.shiftKey && activeRoot.activeElement === last) {
        e.preventDefault()
        first.focus()
      }
    }
  }
  document.addEventListener('keydown', onKey)
  root.querySelectorAll('[data-close]').forEach((b: any) => b.addEventListener('click', closeModal))

  activeModal = {
    root,
    onKey,
    onClose,
    returnFocus: getDomRoot()?.activeElement || document.activeElement
  }

  hydrateAvatars(root)
  hydratePlanets(root)
  onReady?.(root)
  requestAnimationFrame(() => {
    const focusEl = initialFocus ? root.querySelector(initialFocus) : root.querySelector('input, button')
    focusEl?.focus?.()
  })
  return root
}

export function confirmModal({
  title,
  desc,
  confirmText = '确认',
  cancelText = '取消',
  danger = false,
  sub = ''
}: any) {
  return new Promise((resolve: any) => {
    let settled = false
    openModal({
      title,
      sub,
      body: `<p style="font-size:12px;line-height:1.9;color:var(--ink-2)">${desc}</p>`,
      foot: `<button class="btn btn-ghost" type="button" data-cancel>${escapeHTML(cancelText)}</button>
             <button class="btn ${danger ? 'btn-danger' : 'btn-primary'}" type="button" data-confirm>${escapeHTML(confirmText)}</button>`,
      onReady: (root: any) => {
        root.querySelector('[data-cancel]').addEventListener('click', () => {
          settled = true
          closeModal()
          resolve(false)
        })
        root.querySelector('[data-confirm]').addEventListener('click', () => {
          settled = true
          closeModal()
          resolve(true)
        })
      },
      onClose: () => {
        if (!settled) resolve(false)
      }
    })
  })
}

/**
 * 需要输入确认文本的危险操作弹层。
 *
 * 输入与 `expect` 一致前确认按钮保持禁用，避免误触删除；返回是否确认。
 * 呼号比较忽略大小写与服务端“大写存储”口径一致；存档名同样按去空格比较。
 */
export function confirmTypedModal({
  title,
  desc = '',
  expect,
  label = '确认文本',
  placeholder = '',
  confirmText = '确认删除',
  cancelText = '取消',
  sub = ''
}: any) {
  return new Promise((resolve: any) => {
    let settled = false
    const wanted = String(expect ?? '').trim()
    openModal({
      title,
      sub,
      body: `
        <p class="confirm-typed-desc">${desc}</p>
        <label class="confirm-typed">
          <span>${escapeHTML(label)}</span>
          <input type="text" data-typed autocomplete="off" spellcheck="false" autocapitalize="characters"
            placeholder="${escapeHTML(placeholder || wanted)}" aria-describedby="confirm-typed-hint" />
        </label>
        <p class="confirm-typed-hint" id="confirm-typed-hint">请输入 <b>${escapeHTML(wanted)}</b> 以确认</p>
      `,
      foot: `<button class="btn btn-ghost" type="button" data-cancel>${escapeHTML(cancelText)}</button>
             <button class="btn btn-danger" type="button" data-confirm disabled>${escapeHTML(confirmText)}</button>`,
      initialFocus: '[data-typed]',
      onReady: (root: any) => {
        const input = root.querySelector('[data-typed]')
        const confirm = root.querySelector('[data-confirm]')
        const sync = () => {
          const matched = input.value.trim().toUpperCase() === wanted.toUpperCase()
          confirm.disabled = !matched
          root.querySelector('.confirm-typed')?.classList.toggle('is-matched', matched)
        }
        input.addEventListener('input', sync)
        input.addEventListener('keydown', (e: any) => {
          if (e.key !== 'Enter') return
          e.preventDefault()
          if (!confirm.disabled) confirm.click()
        })
        root.querySelector('[data-cancel]').addEventListener('click', () => {
          settled = true
          closeModal()
          resolve(false)
        })
        confirm.addEventListener('click', () => {
          if (confirm.disabled) return
          settled = true
          closeModal()
          resolve(true)
        })
        sync()
      },
      onClose: () => {
        if (!settled) resolve(false)
      }
    })
  })
}

/* ---------- misc ---------- */

export function statusPill(status: any) {
  if (status === 'online') return `<span class="pill is-on"><i></i>在线</span>`
  if (status === 'locked') return `<span class="pill is-off"><i></i>锁定</span>`
  if (status === 'maintenance') return `<span class="pill is-warn"><i></i>维护</span>`
  return `<span class="pill"><i></i>未知</span>`
}

export function modChips(mods: any) {
  return Object.entries(mods || {})
    .map(
      ([k, v]: any) =>
        `<span class="chip ${v > 0 ? '' : 'is-cool'}">${escapeHTML((MOD_LABELS as Record<string, string>)[k] || k)} ${v > 0 ? '+' : ''}${v}%</span>`
    )
    .join('')
}

export function wait(ms: any) {
  return new Promise((r: any) => setTimeout(r, ms))
}

export function kbd(key: any) {
  return `<span class="kbd">${escapeHTML(key)}</span>`
}

export function listPlanetTypes() {
  return PLANET_TYPES
}
