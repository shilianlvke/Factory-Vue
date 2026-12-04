import { computed } from 'vue'
import { useUiStore } from '@/stores/uiStore'

/** 右下工具面板共享状态：由 uiStore.activeTool 统一驱动。 */
export const useFloatingPanel = () => {
  const ui = useUiStore()
  return {
    activeId: computed(() => ui.activeTool),
    toggle(id: string) {
      ui.toggleTool(id as 'statistics' | 'equipment' | 'progress' | 'recipes' | 'chat')
    },
    close(id: string) {
      if (ui.activeTool === id) ui.closeTool()
    }
  }
}
