import type { MaterialId } from '@/types/factory'
import { defineStore } from 'pinia'

type ToolId = 'statistics' | 'equipment' | 'progress' | 'recipes' | 'chat'

interface MqState {
  drawer: boolean
  right: boolean
  mobile: boolean
}

const DRAWER_MQ = '(max-width: 1100px)'
const RIGHT_MQ = '(max-width: 1360px)'
// 与 shell.css / Tailwind 的 sm 断点保持一致（640px），避免 641–680 区间壳层移动态与内容区桌面排版错位。
const MOBILE_MQ = '(max-width: 640px)'

export const useUiStore = defineStore('ui', {
  state: () => ({
    drawerOpen: false,
    rightOpen: false,
    topOpen: false,
    bottomOpen: false,
    settingsOpen: false,
    settingsSection: 'appearance',
    paletteOpen: false,
    activeTool: null as ToolId | null,
    recipeLookup: null as { materialId: MaterialId; mode: 'source' | 'uses' } | null,
    statsMaterialId: null as MaterialId | null,
    factoryFocusIds: [] as string[],
    chatUnread: 0,
    galaxyView: 'system' as 'system' | 'region' | 'galaxy',
    mqState: { drawer: false, right: false, mobile: false } as MqState,
    mediaReady: false
  }),
  getters: {
    anyModalOpen: state => state.settingsOpen || state.paletteOpen,
    sideOverlayOpen: state => (state.drawerOpen && state.mqState.drawer) || (state.rightOpen && state.mqState.right)
  },
  actions: {
    initMedia() {
      if (this.mediaReady || typeof window === 'undefined') return
      this.mediaReady = true
      const drawer = window.matchMedia(DRAWER_MQ)
      const right = window.matchMedia(RIGHT_MQ)
      const mobile = window.matchMedia(MOBILE_MQ)
      const sync = () => {
        this.mqState.drawer = drawer.matches
        this.mqState.right = right.matches
        this.mqState.mobile = mobile.matches
      }
      sync()
      drawer.addEventListener('change', sync)
      right.addEventListener('change', sync)
      mobile.addEventListener('change', sync)
    },
    toggleDrawer() {
      if (this.drawerOpen) {
        this.closeDrawer()
        return
      }
      if (this.rightOpen && this.mqState.right) this.rightOpen = false
      this.drawerOpen = true
    },
    closeDrawer() {
      this.drawerOpen = false
    },
    toggleRight() {
      if (this.rightOpen) {
        this.closeRight()
        return
      }
      if (this.drawerOpen && this.mqState.drawer) this.drawerOpen = false
      this.rightOpen = true
    },
    closeRight() {
      this.rightOpen = false
    },
    closeSideOverlays() {
      if (this.mqState.drawer) this.drawerOpen = false
      if (this.mqState.right) this.rightOpen = false
    },
    toggleTop() {
      this.topOpen = !this.topOpen
    },
    toggleBottom() {
      this.bottomOpen = !this.bottomOpen
    },
    openSettings(section = 'appearance') {
      this.settingsSection = section
      this.settingsOpen = true
      this.paletteOpen = false
      this.closeSideOverlays()
    },
    closeSettings() {
      this.settingsOpen = false
    },
    openPalette() {
      this.paletteOpen = true
      this.closeSideOverlays()
    },
    closePalette() {
      this.paletteOpen = false
    },
    openTool(id: ToolId) {
      this.activeTool = id
    },
    setGalaxyView(view: 'system' | 'region' | 'galaxy') {
      this.galaxyView = view
    },
    toggleTool(id: ToolId) {
      if (this.activeTool === id) this.closeTool()
      else this.openTool(id)
    },
    closeTool() {
      this.recipeLookup = null
      this.activeTool = null
    }
  }
})
