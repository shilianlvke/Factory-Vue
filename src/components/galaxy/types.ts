import type { SolarBody } from '@/config/solarSystem'
import type { Planet } from '@/types/game'

export type GalaxyMapView = 'local' | 'system'

export interface GalaxyMapSlot {
  position: number
  planet: Planet | null
  moon: Planet | null
  solarBody?: SolarBody
}
