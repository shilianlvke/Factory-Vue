import { defineStore } from 'pinia'
import { useGameStore } from './gameStore'
import { BACKGROUND_DEFAULTS } from '@/features/background/schema'

export type ThemeMode = 'light' | 'dark' | 'auto'
export type PlatformMode = 'win' | 'mac'
export type AccentMode = 'blue' | 'teal' | 'green' | 'orange' | 'pink'

export interface Prefs {
  theme: ThemeMode
  platform: PlatformMode
  accent: AccentMode
  material: boolean
  opacity: number
  blur: number
  motionDuration: number
  'background.enabled': boolean
  'background.mode': 'image' | 'solid' | 'slideshow'
  'background.image': string
  'background.recent': Array<{ id: string; name: string; thumb: string }>
  'background.fit': 'fill' | 'fit' | 'stretch' | 'tile' | 'center' | 'span'
  'background.solid': string
  'background.blur': number
  'background.slideshow': {
    name: string
    images: string[]
    interval: string
    shuffle: boolean
    battery: boolean
  }
  'notification.browser': boolean
  'notification.inApp': boolean
  'notification.suppressInFocus': boolean
  'notification.types.construction': boolean
  'notification.types.research': boolean
  'notification.types.unlock': boolean
}

export const PREFS_KEY = 'factory-vue.prefs.v1'

export const APPEARANCE_KEYS: Array<keyof Prefs> = [
  'theme',
  'platform',
  'accent',
  'material',
  'opacity',
  'blur',
  'motionDuration'
]

export const BACKGROUND_KEYS: Array<keyof Prefs> = [
  'background.enabled',
  'background.mode',
  'background.image',
  'background.recent',
  'background.fit',
  'background.solid',
  'background.blur',
  'background.slideshow'
]

export const NOTIFICATION_KEYS: Array<keyof Prefs> = [
  'notification.browser',
  'notification.inApp',
  'notification.suppressInFocus',
  'notification.types.construction',
  'notification.types.research',
  'notification.types.unlock'
]

export const ACCENT_VALUES: AccentMode[] = ['blue', 'teal', 'green', 'orange', 'pink']

const clone = <T>(value: T): T =>
  value && typeof value === 'object' ? (JSON.parse(JSON.stringify(value)) as T) : value

function detectPlatform(): PlatformMode {
  if (typeof navigator === 'undefined') return 'win'
  return /Mac|iPhone|iPad/i.test(navigator.platform || navigator.userAgent) ? 'mac' : 'win'
}

function defaultPrefs(): Prefs {
  return {
    theme: 'auto',
    platform: detectPlatform(),
    accent: 'blue',
    material: true,
    opacity: 94,
    blur: 22,
    motionDuration: 220,
    'background.enabled': BACKGROUND_DEFAULTS.enabled,
    'background.mode': BACKGROUND_DEFAULTS.mode,
    'background.image': BACKGROUND_DEFAULTS.image,
    'background.recent': clone(BACKGROUND_DEFAULTS.recent),
    'background.fit': BACKGROUND_DEFAULTS.fit,
    'background.solid': BACKGROUND_DEFAULTS.solid,
    'background.blur': BACKGROUND_DEFAULTS.blur,
    'background.slideshow': clone(BACKGROUND_DEFAULTS.slideshow),
    'notification.browser': false,
    'notification.inApp': true,
    'notification.suppressInFocus': false,
    'notification.types.construction': true,
    'notification.types.research': true,
    'notification.types.unlock': true
  }
}

export function normalizePrefs(raw: Partial<Prefs> = {}): Prefs {
  const base = defaultPrefs()
  const next: Prefs = { ...base, ...raw }
  if (!['light', 'dark', 'auto'].includes(next.theme)) next.theme = base.theme
  if (!['win', 'mac'].includes(next.platform)) next.platform = base.platform
  if (!ACCENT_VALUES.includes(next.accent)) next.accent = base.accent
  next.material = next.material !== false
  next.opacity = Math.min(100, Math.max(60, Number(next.opacity) || base.opacity))
  next.blur = Math.min(40, Math.max(0, Number(next.blur) || 0))
  next.motionDuration = Math.min(500, Math.max(0, Number(next.motionDuration) || 0))
  if (!['image', 'solid', 'slideshow'].includes(next['background.mode'])) next['background.mode'] = 'image'
  if (!['fill', 'fit', 'stretch', 'tile', 'center', 'span'].includes(next['background.fit']))
    next['background.fit'] = 'fill'
  if (!Array.isArray(next['background.recent'])) next['background.recent'] = []
  if (!next['background.slideshow'] || typeof next['background.slideshow'] !== 'object') {
    next['background.slideshow'] = clone(base['background.slideshow'])
  }
  next['background.enabled'] = next['background.enabled'] !== false
  return next
}

let systemMq: MediaQueryList | null = null
let systemHandler: ((event: MediaQueryListEvent) => void) | null = null

export const usePrefsStore = defineStore('prefs', {
  state: () => ({
    saved: defaultPrefs(),
    draft: defaultPrefs(),
    ready: false,
    systemDark: false
  }),
  getters: {
    resolvedTheme(state): 'light' | 'dark' {
      if (state.saved.theme === 'auto') return state.systemDark ? 'dark' : 'light'
      return state.saved.theme
    },
    dirtyKeys(state): Array<keyof Prefs> {
      const keys = [...APPEARANCE_KEYS, ...BACKGROUND_KEYS, ...NOTIFICATION_KEYS]
      return keys.filter(key => JSON.stringify(state.draft[key]) !== JSON.stringify(state.saved[key]))
    },
    hasDirty(): boolean {
      return this.dirtyKeys.length > 0
    },
    appearanceDirty(): boolean {
      return APPEARANCE_KEYS.some(key => JSON.stringify(this.draft[key]) !== JSON.stringify(this.saved[key]))
    },
    backgroundDirty(): boolean {
      return BACKGROUND_KEYS.some(key => JSON.stringify(this.draft[key]) !== JSON.stringify(this.saved[key]))
    }
  },
  actions: {
    init() {
      if (this.ready) return
      const game = useGameStore()
      this.systemDark =
        typeof window !== 'undefined' ? window.matchMedia('(prefers-color-scheme: dark)').matches : false
      let stored: Partial<Prefs> | null = null
      try {
        const raw = localStorage.getItem(PREFS_KEY)
        if (raw) stored = JSON.parse(raw) as Partial<Prefs>
      } catch {
        stored = null
      }
      if (stored) {
        this.saved = normalizePrefs(stored)
      } else {
        const base = defaultPrefs()
        base.theme = game.isDark === 'dark' ? 'dark' : game.isDark === 'light' ? 'light' : 'auto'
        base['background.enabled'] =
          (game.player as unknown as { backgroundEnabled?: boolean }).backgroundEnabled !== false
        const settings = game.notificationSettings
        base['notification.browser'] = !!settings?.browser
        base['notification.inApp'] = settings?.inApp !== false
        base['notification.suppressInFocus'] = !!settings?.suppressInFocus
        base['notification.types.construction'] = settings?.types?.construction !== false
        base['notification.types.research'] = settings?.types?.research !== false
        base['notification.types.unlock'] = settings?.types?.unlock !== false
        this.saved = base
      }
      this.draft = clone(this.saved)
      this.ready = true
      this.applyAppearance()
      if (typeof window !== 'undefined' && !systemMq) {
        systemMq = window.matchMedia('(prefers-color-scheme: dark)')
        systemHandler = event => {
          this.systemDark = event.matches
          if (this.saved.theme === 'auto') this.applyAppearance()
        }
        systemMq.addEventListener('change', systemHandler)
      }
      this.persist()
    },
    setDraft<K extends keyof Prefs>(key: K, value: Prefs[K]) {
      this.draft[key] = value
    },
    beginEdit() {
      this.draft = clone(this.saved)
      this.applyAppearance(this.saved)
    },
    setDraftMany(patch: Partial<Prefs>) {
      Object.assign(this.draft, patch)
    },
    cycleTheme() {
      const order: ThemeMode[] = ['light', 'dark', 'auto']
      const next = order[(order.indexOf(this.saved.theme) + 1) % order.length] || 'auto'
      this.saved.theme = next
      this.draft.theme = next
      this.persist()
      this.applyAppearance()
    },
    toggleBackground() {
      const next = !this.saved['background.enabled']
      this.saved['background.enabled'] = next
      this.draft['background.enabled'] = next
      this.persist()
    },
    save() {
      this.saved = clone(this.draft)
      this.persist()
      this.applyAppearance()
    },
    discard() {
      this.draft = clone(this.saved)
      this.applyAppearance()
    },
    resetGroup(group: 'appearance' | 'background' | 'notification') {
      const keys =
        group === 'appearance' ? APPEARANCE_KEYS : group === 'background' ? BACKGROUND_KEYS : NOTIFICATION_KEYS
      const defaults = defaultPrefs()
      const patch: Partial<Prefs> = {}
      keys.forEach(key => {
        ;(patch as Record<string, unknown>)[key] = clone(defaults[key])
      })
      this.setDraftMany(patch)
      this.applyAppearance()
    },
    applyAppearance(input?: Prefs) {
      if (typeof document === 'undefined') return
      const prefs = input || this.saved
      const dark = prefs.theme === 'auto' ? this.systemDark : prefs.theme === 'dark'
      const html = document.documentElement
      html.dataset.theme = dark ? 'dark' : 'light'
      html.dataset.themeMode = prefs.theme
      html.dataset.platform = prefs.platform
      html.dataset.accent = prefs.accent
      html.dataset.material = prefs.material ? 'on' : 'off'
      html.style.setProperty('--win-opacity', String(prefs.opacity))
      html.style.setProperty('--win-blur', `${prefs.blur}px`)
      html.style.setProperty('--motion-duration', `${prefs.motionDuration}ms`)
      html.classList.toggle('dark', dark)
      const game = useGameStore()
      game.isDark = dark ? 'dark' : 'light'
    },
    persist() {
      try {
        localStorage.setItem(PREFS_KEY, JSON.stringify(this.saved))
      } catch (error) {
        console.warn('[prefs] 保存失败', error)
      }
    }
  }
})
