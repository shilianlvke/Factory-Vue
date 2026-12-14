/**
 * 星球视觉 ID 清单（不依赖图片资源，服务端创建母星时也能安全引用）。
 * 与 `planetVisuals.ts` 的 `PLANET_VISUALS` 保持一致。
 */
export const PLANET_VISUAL_IDS = [
  'amber-dunes',
  'ember-rift',
  'moss-marsh',
  'verdant-crystal',
  'abyss-ore',
  'harvest-field',
  'violet-basin',
  'glacier-deep',
  'silver-moon',
  'verdant-home',
  'ash-quarry',
  'aurora-core',
  'rust-canyon',
  'storm-gas',
  'void-tide',
  'pale-freeze',
  'ringed-relic',
  'tellus-verdant',
  'frozeta-crater',
  'frozeta-ocean',
  'barren-planet',
  'metal-moon',
  'volcanic-moon',
  'toxic-moon',
  'carbon-moon',
  'ancient-moon',
  'ringed-warm',
  'tidal-locked',
  'high-gravity',
  'low-gravity',
  'ancient-world'
] as const

export type PlanetVisualId = (typeof PLANET_VISUAL_IDS)[number]

export const randomPlanetVisualId = (): PlanetVisualId =>
  PLANET_VISUAL_IDS[Math.floor(Math.random() * PLANET_VISUAL_IDS.length)]!
