import { describe, expect, it } from 'vitest'
import { discoveredSystemKey, FIXED_GALAXY, serializeSiteCoordinate } from '@/core/coordinates'
import { collectVisiblePlanets, toPublicPlanet } from '@/core/protocol'
import type { World } from '@/core/types'
import { systemFromOrdinal } from '@/logic/starcatalog/cell'
import type { Planet, Player } from '@/types/game'

const coordinateAt = (ordinal: number, planet: number) =>
  serializeSiteCoordinate({
    universeId: 'origin',
    region: 0x2e00,
    galaxy: FIXED_GALAXY,
    system: systemFromOrdinal(ordinal),
    planet,
    satellite: 0
  })

const systemKeyAt = (ordinal: number): string =>
  discoveredSystemKey({
    universeId: 'origin',
    region: 0x2e00,
    galaxy: FIXED_GALAXY,
    system: systemFromOrdinal(ordinal)
  })

const planet: Planet = {
  id: 'p1',
  name: 'Hidden',
  ownerId: 'other',
  visualId: 'ocean-2',
  coordinate: coordinateAt(2, 3),
  position: { galaxy: 1, system: 2, position: 3 }
}

const ownPlanet: Planet = {
  id: 'own',
  name: 'Home',
  ownerId: 'viewer',
  coordinate: coordinateAt(2, 1),
  position: { galaxy: 1, system: 2, position: 1 }
}

const player = (id: string, discoveredSystems: Record<string, unknown> = {}): Player =>
  ({
    id,
    name: id,
    cycle: 1,
    planets: id === 'other' ? [planet] : id === 'viewer' ? [ownPlanet] : [],
    discoveredSystems,
    factory: undefined
  }) as unknown as Player

const worldWith = (viewer: Player, other: Player = player('other')): World =>
  ({ cycle: 1, player: viewer, players: [viewer, other], planets: {}, debrisFields: {} }) as unknown as World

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

  it('公共行星保留外观但不带归属', () => {
    const publicPlanet = toPublicPlanet({ ...planet, visualId: 'ocean-2' })
    expect(publicPlanet.visualId).toBe('ocean-2')
    expect(publicPlanet.ownerId).toBeUndefined()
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

  it('发现同系恒星系后才下发邻居行星', () => {
    const viewer = player('viewer')
    const systemId = systemKeyAt(2)
    viewer.discoveredSystems = { [systemId]: true }
    const visible = collectVisiblePlanets(worldWith(viewer), viewer)
    expect(visible['1:2:3']?.id).toBe('p1')
  })

  it('已发现但不同恒星系不向快照下发他人行星', () => {
    const viewer = player('viewer')
    const remote: Planet = {
      ...planet,
      coordinate: coordinateAt(9, 2),
      position: { galaxy: 1, system: 9, position: 2 }
    }
    const other = player('other')
    other.planets = [remote]
    viewer.discoveredSystems = { [systemKeyAt(9)]: true }
    expect(collectVisiblePlanets(worldWith(viewer, other), viewer)).toEqual({})
  })
})
