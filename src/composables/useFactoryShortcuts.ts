import { ref, watch } from 'vue'

export const FACTORY_SHORTCUTS = [
  { id: 'togglePower', label: '启用 / 停用', key: 'P' },
  { id: 'upgrade', label: '升级', key: 'U' },
  { id: 'clear', label: '清空槽位', key: 'Shift+X' },
  { id: 'focus', label: '居中显示', key: '' },
  { id: 'resetView', label: '复位画布', key: 'F' },
  { id: 'zoomIn', label: '放大', key: '=' },
  { id: 'zoomOut', label: '缩小', key: '-' },
  { id: 'configure', label: '打开 / 关闭配置', key: 'E' },
  { id: 'copy', label: '复制槽位配置', key: 'C' },
  { id: 'paste', label: '粘贴槽位配置', key: 'V' }
] as const

export const PANEL_SHORTCUTS = [
  { id: 'recipes', label: '配方图鉴', key: 'R' },
  { id: 'progress', label: '进度', key: 'J' },
  { id: 'statistics', label: '生产统计', key: 'T' }
] as const

export const ALL_FACTORY_SHORTCUTS = [...FACTORY_SHORTCUTS, ...PANEL_SHORTCUTS]
export type FactoryShortcut = typeof ALL_FACTORY_SHORTCUTS[number]['id']
const storageKey = 'factorio-production-shortcuts'
const defaultKeys = Object.fromEntries(ALL_FACTORY_SHORTCUTS.map(({ id, key }) => [id, key])) as Record<FactoryShortcut, string>

export function factoryShortcutKey(event: KeyboardEvent): string {
  if (event.ctrlKey || event.metaKey || event.altKey) return ''
  if (event.key === '+' || event.key === '=' || event.key === '-') return event.key
  if (!/^[a-z0-9]$/i.test(event.key)) return ''
  return (event.shiftKey ? 'Shift+' : '') + event.key.toUpperCase()
}

function createFactoryShortcuts() {
  const defaults = () => ({
    enabled: true,
    panelsEnabled: true,
    keys: { ...defaultKeys },
    emptyOnly: false,
    confirmPaste: false,
    fitOnFocus: true
  })
  const preferences = ref(defaults())
  try {
    const raw = localStorage.getItem(storageKey)
    if (raw) {
      const saved = JSON.parse(raw)
      for (const name of ['enabled', 'panelsEnabled', 'emptyOnly', 'confirmPaste', 'fitOnFocus'] as const) {
        if (typeof saved?.[name] === 'boolean') preferences.value[name] = saved[name]
      }
      const usedKeys = new Set<string>()
      for (const { id } of ALL_FACTORY_SHORTCUTS) {
        let key = saved?.keys?.[id]
        if (id === 'togglePower' && key === undefined) key = saved?.keys?.disable || saved?.keys?.enable
        if (id === 'focus' && saved?.keys?.resetView === undefined && key === 'F') key = ''
        const binding = typeof key === 'string' && /^(?:(?:Shift\+)?[A-Z0-9]|[+=-])?$/.test(key) ? key : defaultKeys[id]
        preferences.value.keys[id] = usedKeys.has(binding) ? '' : binding
        if (binding) usedKeys.add(binding)
      }
    }
  } catch {
    preferences.value = defaults()
  }
  watch(preferences, value => {
    localStorage.setItem(storageKey, JSON.stringify(value))
  }, { deep: true })

  return { preferences, reset: () => { preferences.value = defaults() } }
}

const shortcuts = createFactoryShortcuts()
export const useFactoryShortcuts = () => shortcuts

export type FactoryShortcutPreferences = ReturnType<typeof useFactoryShortcuts>['preferences']['value']
