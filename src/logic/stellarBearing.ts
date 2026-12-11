import { LAYOUT_CONFIG } from '@/config/galaxyConfig'
import type { StarSystem } from '@/types/galaxy'

/** 把银河平面上绕银心的角度换成 24 小时制显示。 */
export function formatStellarBearing(system: StarSystem): { short: string; full: string } {
  const center = LAYOUT_CONFIG.SPACE / 2
  const radians = Math.atan2(center - system.coords.y, system.coords.x - center)
  const turn = (radians / (2 * Math.PI) + 1) % 1
  const tenths = Math.round(turn * 864000) % 864000
  const hours = Math.floor(tenths / 36000)
  const minutes = Math.floor(tenths / 600) % 60
  const seconds = (tenths % 600) / 10
  const short = `${String(hours).padStart(2, '0')}h ${String(minutes).padStart(2, '0')}m`
  return { short, full: `${short} ${seconds.toFixed(1).padStart(4, '0')}s` }
}
