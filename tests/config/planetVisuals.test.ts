import { describe, expect, it } from 'vitest'
import { PLANET_VISUALS, visualForPlanet } from '@/config/planetVisuals'
import { PLANET_VISUAL_IDS } from '@/config/planetVisualIds'
import { createInitialPlanet } from '@/logic/planetLogic'

const homePlanet = (ownerId: string, visualId?: string) => ({
  id: 'planet1',
  ownerId,
  visualId,
  position: { galaxy: 1, system: 1, position: 1 }
})

describe('visualForPlanet', () => {
  it('keeps the id list in sync with the visual catalog', () => {
    expect(PLANET_VISUALS.map(visual => visual.id)).toEqual([...PLANET_VISUAL_IDS])
  })

  it('assigns a valid random visual when creating a planet', () => {
    const planet = createInitialPlanet('new-player')
    expect(PLANET_VISUAL_IDS).toContain(planet.visualId)
  })

  it('uses the persisted visual id before the legacy home fallback', () => {
    expect(visualForPlanet(homePlanet('player1', 'glacier-deep'), 'planet1')?.id).toBe('glacier-deep')
  })

  it('keeps the same home planet visual for the same player', () => {
    const first = visualForPlanet(homePlanet('player1'), 'planet1')
    const second = visualForPlanet(homePlanet('player1'), 'planet1')
    expect(first?.id).toBe(second?.id)
  })

  it('assigns varied home planet visuals across new players', () => {
    const ids = Array.from({ length: 40 }, (_, index) => `new-player-${index}`)
    const homeVisuals = new Set(ids.map(ownerId => visualForPlanet(homePlanet(ownerId), 'planet1')?.id))
    expect(homeVisuals.size).toBeGreaterThan(5)
  })
})

