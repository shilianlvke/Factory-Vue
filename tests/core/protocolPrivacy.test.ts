import { describe, expect, it } from 'vitest'
import { collectVisiblePlanets, toPublicPlanet } from '@/core/protocol'
import { regionOfGalaxy } from '@/config/galaxyConfig'
import type { Planet, Player } from '@/types/game'
import type { World } from '@/core/types'

const planet: Planet = {
  id: 'p1',
  name: 'Hidden',
  ownerId: 'other',
  position: { galaxy: 1, system: 2, position: 3 }
}

const player = (id: string, discoveredSystems: Record<string, unknown> = {}): Player =>
  ({
    id,
    name: id,
    cycle: 1,
    planets: id === 'other' ? [planet] : [],
    discoveredSystems,
    factory: undefined
  }) as unknown as Player

const worldWith = (viewer: Player): World =>
  ({ cycle: 1, player: viewer, players: [viewer, player('other')], planets: {}, debrisFields: {}, caravans: [] }) as unknown as World

describe('联机快照隐私', () => {
  it('公共行星不携带 ownerId，只保留占用标记', () => {
    const publicPlanet = toPublicPlanet(planet)
    expect(publicPlanet.ownerId).toBeUndefined()
    expect(publicPlanet.occupied).toBe(true)
    expect(publicPlanet.name).toBe('Hidden')
    expect(publicPlanet.id.startsWith('pub_')).toBe(true)
    expect(publicPlanet.id).not.toContain('other')
    expect(publicPlanet.id).not.toContain('p1')
  })

  it('公共行星 id 稳定且不含坐标', () => {
    const first = toPublicPlanet(planet).id
    const second = toPublicPlanet({ ...planet }).id
    expect(first).toBe(second)
    expect(first).not.toContain('1:2:3')
  })

  it('未发现恒星系不向他人的行星下发快照', () => {
    const viewer = player('viewer')
    expect(collectVisiblePlanets(worldWith(viewer), viewer)).toEqual({})
  })

  it('发现恒星系后才下发该系行星', () => {
    const viewer = player('viewer')
    const systemId = `1:${regionOfGalaxy(1)}:2`
    viewer.discoveredSystems = { [systemId]: true }
    const visible = collectVisiblePlanets(worldWith(viewer), viewer)
    expect(visible['1:2:3']?.id).toBe('p1')
  })
})