/* 全局壳层快捷键：命令面板、工具坞、Esc 关闭。 */

import { onMounted, onUnmounted } from 'vue'
import { useRoute } from 'vue-router'
import { useUiStore } from '@/stores/uiStore'
import { PANEL_SHORTCUTS, factoryShortcutKey, useFactoryShortcuts } from '@/composables/useFactoryShortcuts'
import { MATERIALS } from '@/config/gameConfig'
import type { MaterialId } from '@/types/factory'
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
    return !!target.closest(
      'input, textarea, select, [contenteditable]:not([contenteditable="false"]), [role="combobox"]'
    )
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
      // 统计面板及其弹窗交给 Dialog 按层处理 Esc。
      if (ui.statsMaterialId || ui.activeTool === 'statistics' || ui.activeTool === 'recipes') return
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
    if (event.repeat || isTypingTarget(event.target)) return
    const key = factoryShortcutKey(event)
    if (ui.statsMaterialId || ui.activeTool === 'statistics') return
    if (ui.activeTool === 'recipes' && key === 'F') return
    const focused = event.target instanceof Element ? event.target.closest<HTMLElement>('[data-recipe-material]') : null
    const hovered = document.querySelectorAll<HTMLElement>('[data-recipe-material]:hover')
    const pointed = hovered[hovered.length - 1]
    const hoveredId = pointed?.dataset.recipeMaterial as MaterialId | undefined
    // T 只认鼠标下的物料，不沿用上一次点击留下的键盘焦点。
    if (key && key === preferences.value.keys.statistics && preferences.value.panelsEnabled &&
        hoveredId && MATERIALS[hoveredId] && !document.querySelector('[role="alertdialog"][data-state="open"]')) {
      event.preventDefault()
      ui.statsMaterialId = hoveredId
      return
    }
    const target = pointed ?? focused
    const materialId = target?.dataset.recipeMaterial as MaterialId | undefined
    const dialog = target?.closest('[role="dialog"][data-state="open"]') ?? document.querySelector('[role="dialog"][data-state="open"]')
    if (
      key &&
      preferences.value.panelsEnabled &&
      materialId &&
      MATERIALS[materialId] &&
      (!dialog ||
        (dialog.getAttribute('role') === 'dialog' &&
          (dialog.contains(target ?? null) || Boolean(target?.dataset.recipeInstance)))) &&
      (key === preferences.value.keys.recipes || key === preferences.value.keys.recipeUses)
    ) {
      event.preventDefault()
      ui.recipeLookup = { materialId, mode: key === preferences.value.keys.recipeUses ? 'uses' : 'source' }
      ui.openTool('recipes')
      return
    }
    if (hasBlockingDialog()) return
    if (!preferences.value.panelsEnabled) return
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
