/* 背景设置的共享数据模型：常量、默认值与归一化。 */

export type BackgroundMode = 'image' | 'solid' | 'slideshow'
export type BackgroundFit = 'fill' | 'fit' | 'stretch' | 'tile' | 'center' | 'span'

export interface BackgroundRecentItem {
  id: string
  name: string
  thumb: string
}

export interface BackgroundSlideshow {
  name: string
  images: string[]
  interval: string
  shuffle: boolean
  battery: boolean
}

export interface BackgroundPrefs {
  enabled: boolean
  mode: BackgroundMode
  image: string
  recent: BackgroundRecentItem[]
  fit: BackgroundFit
  solid: string
  blur: number
  slideshow: BackgroundSlideshow
}

export const FIT_VALUES: BackgroundFit[] = ['fill', 'fit', 'stretch', 'tile', 'center', 'span']
export const MODE_VALUES: BackgroundMode[] = ['image', 'solid', 'slideshow']
export const INTERVAL_VALUES = ['1', '5', '10', '30', '60', '360', '1440'] as const

export const FALLBACK_COLORS = [
  '#FF8C00',
  '#E81123',
  '#D13438',
  '#C30052',
  '#BF0077',
  '#9A0089',
  '#881798',
  '#744DA9',
  '#10893E',
  '#107C10',
  '#018574',
  '#2D7D9A',
  '#0063B1',
  '#6B69D6',
  '#8E8CD8',
  '#8764B8',
  '#038387',
  '#486860',
  '#525E54',
  '#7E735F',
  '#4C4A48',
  '#515C6B',
  '#4A5459',
  '#000000'
]

export const FALLBACK_SLIDESHOW: BackgroundSlideshow = {
  name: '',
  images: [],
  interval: '30',
  shuffle: false,
  battery: false
}

export const BACKGROUND_DEFAULTS: BackgroundPrefs = {
  enabled: true,
  mode: 'image',
  image: '',
  recent: [],
  fit: 'fill',
  solid: '#000000',
  blur: 0,
  slideshow: FALLBACK_SLIDESHOW
}

const isObject = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v)

function normalizeRecent(value: unknown): BackgroundRecentItem[] {
  if (!Array.isArray(value)) return []
  return value
    .filter(item => isObject(item) && typeof item.id === 'string' && item.id)
    .slice(0, 5)
    .map(item => ({
      id: String(item.id),
      name: typeof item.name === 'string' ? item.name : '',
      thumb: typeof item.thumb === 'string' ? item.thumb : ''
    }))
}

function normalizeSlideshow(value: unknown): BackgroundSlideshow {
  const raw = isObject(value) ? value : {}
  const interval = INTERVAL_VALUES.includes(String(raw.interval) as (typeof INTERVAL_VALUES)[number])
    ? String(raw.interval)
    : '30'
  return {
    name: typeof raw.name === 'string' ? raw.name : '',
    images: Array.isArray(raw.images) ? raw.images.filter(id => typeof id === 'string' && id) : [],
    interval,
    shuffle: !!raw.shuffle,
    battery: !!raw.battery
  }
}

/** 从扁平偏好对象中提取并归一化背景设置。 */
export function normalizeBackgroundPrefs(source: Record<string, unknown> = {}): BackgroundPrefs {
  const mode = MODE_VALUES.includes(source['background.mode'] as BackgroundMode)
    ? (source['background.mode'] as BackgroundMode)
    : 'image'
  const fit = FIT_VALUES.includes(source['background.fit'] as BackgroundFit)
    ? (source['background.fit'] as BackgroundFit)
    : 'fill'
  const solid = /^#[0-9a-f]{6}$/i.test(String(source['background.solid'] || ''))
    ? String(source['background.solid'])
    : '#000000'
  const blurRaw = Number(source['background.blur'])
  const blur = Number.isFinite(blurRaw) ? Math.min(40, Math.max(0, Math.round(blurRaw))) : 0
  return {
    enabled: source['background.enabled'] !== false,
    mode,
    image: typeof source['background.image'] === 'string' ? source['background.image'] : '',
    recent: normalizeRecent(source['background.recent']),
    fit,
    solid,
    blur,
    slideshow: normalizeSlideshow(source['background.slideshow'])
  }
}

/** 把 BackgroundPrefs 写回扁平偏好键。 */
export function backgroundToPrefs(prefs: BackgroundPrefs): Record<string, unknown> {
  return {
    'background.enabled': prefs.enabled,
    'background.mode': prefs.mode,
    'background.image': prefs.image,
    'background.recent': prefs.recent,
    'background.fit': prefs.fit,
    'background.solid': prefs.solid,
    'background.blur': prefs.blur,
    'background.slideshow': prefs.slideshow
  }
}
