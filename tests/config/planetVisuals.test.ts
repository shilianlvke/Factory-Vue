import { describe, expect, it } from 'vitest'
import { visualForPlanet } from '@/config/planetVisuals'

const homePlanet = (ownerId: string) => ({
  id: 'planet1',
  ownerId,
  position: { galaxy: 1, system: 1, position: 1 }
})

describe('visualForPlanet', () => {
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
