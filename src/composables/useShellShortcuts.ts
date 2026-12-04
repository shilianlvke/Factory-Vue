/* 全局壳层快捷键：命令面板、工具坞、Esc 关闭。 */

import { onMounted, onUnmounted } from 'vue'
import { useRoute } from 'vue-router'
import { useUiStore } from '@/stores/uiStore'
import { PANEL_SHORTCUTS, factoryShortcutKey, useFactoryShortcuts } from '@/composables/useFactoryShortcuts'
import { allowShortcut } from '@/composables/useShortcutPace'

const TOOL_BY_PANEL: Record<string, 'recipes' | 'progress' | 'statistics'> = {
  recipes: 'recipes',
  progress: 'progress',
  statistics: 'statistics'
}

export function useShellShortcuts(): void {
  const ui = useUiStore()
  const route = useRoute()
  const { preferences } = useFactoryShortcuts()

  const isTypingTarget = (target: EventTarget | null): boolean => {
    if (!(target instanceof Element)) return false
    return !!target.closest('input, textarea, select, [contenteditable]:not([contenteditable="false"]), [role="combobox"]')
  }

  const hasBlockingDialog = (): boolean => {
    return !!document.querySelector('[role="dialog"][data-state="open"], [role="alertdialog"][data-state="open"]')
  }

  const onKeydown = (event: KeyboardEvent): void => {
    if (event.isComposing || event.keyCode === 229) return
    const mod = event.ctrlKey || event.metaKey
    if (mod && event.key.toLowerCase() === 'k') {
      if (ui.settingsOpen) return
      event.preventDefault()
      if (ui.paletteOpen) ui.closePalette()
      else ui.openPalette()
      return
    }
    if (event.key === 'Escape') {
      if (ui.paletteOpen) {
        ui.closePalette()
        return
      }
      if (ui.activeTool) {
        ui.closeTool()
        return
      }
      if (ui.rightOpen && ui.mqState.right) {
        ui.closeRight()
        return
      }
      if (ui.drawerOpen && ui.mqState.drawer) {
        ui.closeDrawer()
      }
      return
    }
    if (ui.settingsOpen || ui.paletteOpen) return
    if (route.path === '/') return
    if (event.repeat || isTypingTarget(event.target) || hasBlockingDialog()) return
    if (!preferences.value.panelsEnabled) return
    const key = factoryShortcutKey(event)
    if (!key) return
    const shortcut = PANEL_SHORTCUTS.find(item => preferences.value.keys[item.id] === key)
    if (!shortcut) return
    const tool = TOOL_BY_PANEL[shortcut.id]
    if (!tool) return
    event.preventDefault()
    if (allowShortcut('panels', 220)) ui.toggleTool(tool)
  }

  onMounted(() => window.addEventListener('keydown', onKeydown, true))
  onUnmounted(() => window.removeEventListener('keydown', onKeydown, true))
}
