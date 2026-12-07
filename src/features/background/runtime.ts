/* 背景运行时：把偏好映射为 .app-desktop 壁纸，并维护幻灯片与模糊。 */

import { reactive, watch } from 'vue'
import { usePrefsStore } from '@/stores/prefsStore'
import { useUiStore } from '@/stores/uiStore'
import { normalizeBackgroundPrefs, type BackgroundPrefs } from './schema'
import { getImageUrl } from './imageStore'
import './background.css'

const FIT_STYLE: Record<string, [string, string, string]> = {
  fill: ['cover', 'center', 'no-repeat'],
  fit: ['contain', 'center', 'no-repeat'],
  stretch: ['100% 100%', 'center', 'no-repeat'],
  tile: ['auto', 'left top', 'repeat'],
  center: ['auto', 'center', 'no-repeat'],
  span: ['100% 100%', 'center', 'no-repeat']
}

const DEFAULT_FIT_STYLE: [string, string, string] = ['cover', 'center', 'no-repeat']

export interface WallpaperState {
  mode: 'image' | 'solid' | 'slideshow'
  url: string
  color: string
  fit: string
  blur: number
  index: number
  total: number
  active: boolean
}

export const wallpaperState = reactive<WallpaperState>({
  mode: 'image',
  url: '',
  color: '#000000',
  fit: 'fill',
  blur: 0,
  index: 0,
  total: 0,
  active: false
})

let started = false
let applySeq = 0
let timer = 0
let slideKey = ''
let slideUrls: string[] = []
let slideIndex = 0
let slideUrl = ''
let batteryManager: BatteryManagerLike | null = null
let batteryReady = false
let batteryListening = false

interface BatteryManagerLike {
  charging: boolean
  addEventListener?: (type: string, listener: () => void) => void
}

const root = () => document.documentElement

function activePrefs(): BackgroundPrefs {
  const prefs = usePrefsStore()
  const ui = useUiStore()
  const source = ui.settingsOpen ? prefs.draft : prefs.saved
  return normalizeBackgroundPrefs(source as unknown as Record<string, unknown>)
}

function clearTimer(): void {
  if (timer) {
    clearInterval(timer)
    timer = 0
  }
}

function clearBackground(): void {
  const el = root()
  delete el.dataset.pluginBg
  delete el.dataset.pluginBgBlur
  el.style.removeProperty('--plugin-bg-image')
  el.style.removeProperty('--plugin-bg-color')
  el.style.removeProperty('--plugin-bg-blur')
  el.style.removeProperty('--plugin-bg-size')
  el.style.removeProperty('--plugin-bg-position')
  el.style.removeProperty('--plugin-bg-repeat')
  wallpaperState.active = false
  wallpaperState.url = ''
  wallpaperState.total = 0
}

function writeBlur(value: number): void {
  const el = root()
  const px = Math.min(40, Math.max(0, Math.round(Number(value) || 0)))
  if (px > 0) {
    el.dataset.pluginBgBlur = 'on'
    el.style.setProperty('--plugin-bg-blur', `${px}px`)
  } else {
    delete el.dataset.pluginBgBlur
    el.style.removeProperty('--plugin-bg-blur')
  }
  wallpaperState.blur = px
}

function writeImage(url: string, fit: string, mode: 'image' | 'slideshow'): void {
  const el = root()
  const style = FIT_STYLE[fit] || DEFAULT_FIT_STYLE
  el.dataset.pluginBg = mode
  el.style.setProperty('--plugin-bg-image', `url("${url}")`)
  el.style.setProperty('--plugin-bg-size', style[0])
  el.style.setProperty('--plugin-bg-position', style[1])
  el.style.setProperty('--plugin-bg-repeat', style[2])
  wallpaperState.mode = mode
  wallpaperState.url = url
  wallpaperState.fit = fit
  wallpaperState.active = true
}

function writeSolid(color: string): void {
  const el = root()
  el.dataset.pluginBg = 'solid'
  el.style.setProperty('--plugin-bg-color', /^#[0-9a-f]{6}$/i.test(color) ? color : '#000000')
  wallpaperState.mode = 'solid'
  wallpaperState.color = color
  wallpaperState.url = ''
  wallpaperState.active = true
}

async function batteryOn(): Promise<boolean> {
  const nav = navigator as unknown as { getBattery?: () => Promise<BatteryManagerLike> }
  if (!batteryReady && typeof nav.getBattery === 'function') {
    try {
      batteryManager = await nav.getBattery()
      batteryReady = true
      if (!batteryListening && batteryManager?.addEventListener) {
        batteryManager.addEventListener('chargingchange', () => {
          void applyBackground()
        })
        batteryListening = true
      }
    } catch {
      batteryReady = true
    }
  }
  return batteryManager ? !batteryManager.charging : false
}

function stopSlideshow(reset = true): void {
  clearTimer()
  if (reset) {
    slideKey = ''
    slideUrls = []
    slideIndex = 0
    slideUrl = ''
  }
}

function startTimer(interval: string, shuffle: boolean, allowBattery: boolean, fit: string): void {
  clearTimer()
  const minutes = Math.max(1, Number(interval) || 30)
  timer = window.setInterval(
    async () => {
      if (document.visibilityState === 'hidden') return
      if (!allowBattery && (await batteryOn())) return
      if (!slideUrls.length) return
      if (shuffle && slideUrls.length > 1) {
        let next = slideIndex
        while (next === slideIndex) next = Math.floor(Math.random() * slideUrls.length)
        slideIndex = next
      } else {
        slideIndex = (slideIndex + 1) % slideUrls.length
      }
      const nextUrl = slideUrls[slideIndex]
      if (!nextUrl) return
      slideUrl = nextUrl
      writeImage(nextUrl, fit, 'slideshow')
      wallpaperState.index = slideIndex
    },
    minutes * 60 * 1000
  )
}

async function ensureTimer(slideshow: BackgroundPrefs['slideshow'], fit: string): Promise<void> {
  if (!slideUrls.length) return
  if (!slideshow.battery && (await batteryOn())) {
    clearTimer()
    return
  }
  startTimer(slideshow.interval, slideshow.shuffle, slideshow.battery, fit)
}

async function applyBackground(): Promise<void> {
  if (typeof document === 'undefined') return
  const seq = ++applySeq
  const prefs = activePrefs()
  if (!prefs.enabled) {
    stopSlideshow()
    clearBackground()
    return
  }

  const fit = prefs.fit
  if (prefs.mode === 'solid') {
    stopSlideshow()
    writeSolid(prefs.solid)
    writeBlur(prefs.blur)
    return
  }

  if (prefs.mode === 'image') {
    stopSlideshow()
    if (!prefs.image) {
      clearBackground()
      return
    }
    const url = await getImageUrl(prefs.image)
    if (seq !== applySeq) return
    if (url) {
      writeImage(url, fit, 'image')
      writeBlur(prefs.blur)
    } else {
      clearBackground()
    }
    return
  }

  const album = prefs.slideshow
  if (!album.images.length) {
    stopSlideshow()
    clearBackground()
    return
  }

  const urls: string[] = []
  for (const id of album.images) {
    const url = await getImageUrl(id)
    if (seq !== applySeq) return
    if (url) urls.push(url)
  }
  if (!urls.length) {
    stopSlideshow()
    clearBackground()
    return
  }

  const key = JSON.stringify([album.images, album.interval, album.shuffle, album.battery])
  if (key !== slideKey) {
    stopSlideshow(false)
    slideKey = key
    slideUrls = urls
    slideIndex = 0
    slideUrl = urls[0]!
  } else {
    slideUrls = urls
    if (!slideUrl || !urls.includes(slideUrl)) slideUrl = urls[0]!
  }

  writeImage(slideUrl, fit, 'slideshow')
  writeBlur(prefs.blur)
  wallpaperState.index = slideIndex
  wallpaperState.total = urls.length
  await ensureTimer(album, fit)
}

function onVisibility(): void {
  if (document.visibilityState === 'visible') void applyBackground()
}

export function setupBackgroundRuntime(): void {
  if (started || typeof document === 'undefined') return
  started = true
  const prefs = usePrefsStore()
  const ui = useUiStore()
  watch(
    [() => ui.settingsOpen, () => prefs.saved, () => prefs.draft],
    () => {
      void applyBackground()
    },
    { deep: true, immediate: true }
  )
  document.addEventListener('visibilitychange', onVisibility)
}
