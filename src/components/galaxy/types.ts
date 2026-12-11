import type { Planet } from '@/types/game'
import type { SolarBody } from '@/config/solarSystem'

export type GalaxyMapView = 'system' | 'region' | 'galaxy'

export interface GalaxyMapSlot {
  position: number
  planet: Planet | null
  moon: Planet | null
  solarBody?: SolarBody
}
