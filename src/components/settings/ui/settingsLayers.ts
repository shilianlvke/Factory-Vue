import { ref } from 'vue'

/** 设置页内部浮层计数：用于让 Esc 先关闭下拉菜单/弹窗，而不是直接关闭设置窗口。 */
export const settingsOverlayCount = ref(0)

export function pushSettingsOverlay(): void {
  settingsOverlayCount.value += 1
}

export function popSettingsOverlay(): void {
  settingsOverlayCount.value = Math.max(0, settingsOverlayCount.value - 1)
}
