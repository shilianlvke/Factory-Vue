import { ref, watch } from 'vue'

export const FACTORY_SHORTCUTS = [
  { id: 'togglePower', label: '启用 / 停用', key: 'P' },
  { id: 'manageZone', label: '管理此区域', key: 'Shift+E' },
  { id: 'upgradeMax', label: '升至上限', key: 'Shift+U' },
  { id: 'upgrade', label: '升级', key: 'U' },
  { id: 'clear', label: '清空槽位', key: 'Shift+X' },
  { id: 'focus', label: '居中显示', key: '' },
  { id: 'resetView', label: '复位画布', key: 'F' },
  { id: 'zoomIn', label: '放大', key: '=' },
  { id: 'zoomOut', label: '缩小', key: '-' },
  { id: 'configure', label: '打开 / 关闭配置', key: 'E' },
  { id: 'copy', label: '复制槽位配置', key: 'C' },
  { id: 'panUp', label: '视野上移', key: 'W' },
  { id: 'panLeft', label: '视野左移', key: 'A' },
  { id: 'panDown', label: '视野下移', key: 'S' },
  { id: 'panRight', label: '视野右移', key: 'D' },
  { id: 'createZone', label: '创建区域', key: 'Shift+N' },
  { id: 'build', label: '新建建筑', key: 'N' },
  { id: 'paste', label: '粘贴槽位配置', key: 'V' }
] as const

export const PANEL_SHORTCUTS = [
  { id: 'recipes', label: '配方图鉴', key: 'R' },
  { id: 'progress', label: '进度', key: 'L' },
  { id: 'statistics', label: '生产统计', key: 'T' }
] as const

export const RECIPE_SHORTCUTS = [{ id: 'recipeUses', label: '查看材料用途', key: 'U' }] as const
export const ALL_FACTORY_SHORTCUTS = [...FACTORY_SHORTCUTS, ...PANEL_SHORTCUTS, ...RECIPE_SHORTCUTS]
export type FactoryShortcut = (typeof ALL_FACTORY_SHORTCUTS)[number]['id']
const storageKey = 'factorio-production-shortcuts'
const defaultKeys = Object.fromEntries(ALL_FACTORY_SHORTCUTS.map(({ id, key }) => [id, key])) as Record<
  FactoryShortcut,
  string
>

export function factoryShortcutKey(event: KeyboardEvent): string {
  if (event.ctrlKey || event.metaKey || event.altKey) return ''
  if (event.key === '+' || event.key === '=' || event.key === '-') return event.key
  if (!/^[a-z0-9]$/i.test(event.key)) return ''
  return (event.shiftKey ? 'Shift+' : '') + event.key.toUpperCase()
}

export function shortcutsConflict(first: FactoryShortcut, second: FactoryShortcut): boolean {
  if (first === 'recipeUses') return !FACTORY_SHORTCUTS.some(item => item.id === second)
  if (second === 'recipeUses') return !FACTORY_SHORTCUTS.some(item => item.id === first)
  return true
}

function createFactoryShortcuts() {
  const defaults = () => ({
    enabled: true,
    panelsEnabled: true,
    keys: { ...defaultKeys },
    emptyOnly: false,
    confirmPaste: false,
    panSpeed: 100,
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
      if (typeof saved?.panSpeed === 'number' && Number.isFinite(saved.panSpeed)) {
        preferences.value.panSpeed = Math.max(50, Math.min(200, saved.panSpeed))
      }
      const usedKeys = new Map<string, FactoryShortcut>()
      for (const { id } of ALL_FACTORY_SHORTCUTS) {
        let key = saved?.keys?.[id]
        if (id === 'togglePower' && key === undefined) key = saved?.keys?.disable || saved?.keys?.enable
        if (id === 'focus' && saved?.keys?.resetView === undefined && key === 'F') key = ''
        if (
          id === 'progress' &&
          key === 'J' &&
          !Object.entries(saved?.keys ?? {}).some(([action, binding]) => action !== 'progress' && binding === 'L')
        ) {
          key = 'L'
        }
        const binding = typeof key === 'string' && /^(?:(?:Shift\+)?[A-Z0-9]|[+=-])?$/.test(key) ? key : defaultKeys[id]
        const other = usedKeys.get(binding)
        preferences.value.keys[id] = other && shortcutsConflict(id, other) ? '' : binding
        if (binding && id !== 'recipeUses') usedKeys.set(binding, id)
      }
    }
  } catch {
    preferences.value = defaults()
  }
  watch(
    preferences,
    value => {
      localStorage.setItem(storageKey, JSON.stringify(value))
    },
    { deep: true }
  )

  return {
    preferences,
    reset: () => {
      preferences.value = defaults()
    }
  }
}

const shortcuts = createFactoryShortcuts()
export const useFactoryShortcuts = () => shortcuts

export type FactoryShortcutPreferences = ReturnType<typeof useFactoryShortcuts>['preferences']['value']
