import type { PlanetVisualId } from '@/config/planetVisualIds'
import type { PlanetProfile } from '@/types/galaxy'

export interface SolarBody {
  orbit: number
  nameKey: string
  visualId: PlanetVisualId
  profile: PlanetProfile
  moonKeys?: readonly string[]
}

/** 起始太阳系的共同模板。轨道距离为近似值，地貌与危险按游戏使用。 */
export const SOLAR_SYSTEM_BODIES: readonly SolarBody[] = [
  { orbit: 1, nameKey: 'solarSystem.mercury', visualId: 'ash-quarry', profile: { biome: 'rocky', sizeClass: 1, resourceBias: 'metal', hazard: 'extremeHeat', orbitDistance: 0.39 } },
  { orbit: 2, nameKey: 'solarSystem.venus', visualId: 'ember-rift', profile: { biome: 'toxic', sizeClass: 2, resourceBias: 'deuterium', hazard: 'extremeHeat', orbitDistance: 0.72 } },
  { orbit: 3, nameKey: 'solarSystem.earth', visualId: 'verdant-home', profile: { biome: 'lush', sizeClass: 2, resourceBias: 'balanced', hazard: 'none', orbitDistance: 1 }, moonKeys: ['solarSystem.moon'] },
  { orbit: 4, nameKey: 'solarSystem.mars', visualId: 'amber-dunes', profile: { biome: 'desert', sizeClass: 1, resourceBias: 'metal', hazard: 'none', orbitDistance: 1.52 }, moonKeys: ['solarSystem.phobos', 'solarSystem.deimos'] },
  { orbit: 5, nameKey: 'solarSystem.jupiter', visualId: 'storm-gas', profile: { biome: 'gas', sizeClass: 3, resourceBias: 'deuterium', hazard: 'storm', orbitDistance: 5.2 }, moonKeys: ['solarSystem.europa', 'solarSystem.ganymede'] },
  { orbit: 6, nameKey: 'solarSystem.saturn', visualId: 'ringed-relic', profile: { biome: 'gas', sizeClass: 3, resourceBias: 'deuterium', hazard: 'storm', orbitDistance: 9.58 }, moonKeys: ['solarSystem.titan', 'solarSystem.enceladus'] },
  { orbit: 7, nameKey: 'solarSystem.uranus', visualId: 'pale-freeze', profile: { biome: 'gas', sizeClass: 3, resourceBias: 'crystal', hazard: 'extremeCold', orbitDistance: 19.2 } },
  { orbit: 8, nameKey: 'solarSystem.neptune', visualId: 'void-tide', profile: { biome: 'gas', sizeClass: 3, resourceBias: 'crystal', hazard: 'extremeCold', orbitDistance: 30.05 }, moonKeys: ['solarSystem.triton'] }
]

export const solarBodyAt = (orbit: number): SolarBody | undefined =>
  SOLAR_SYSTEM_BODIES.find(body => body.orbit === orbit)
