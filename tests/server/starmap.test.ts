import { describe, expect, it } from 'vitest'
import { galaxyView, regionView, systemView } from '../../server/starmap/service'
import { viewSystemKey } from '../../server/viewSlots'
import type { ServerState } from '../../server/state'

const coordinate = {
  universeId: 'origin',
  region: 0x2e00,
  galaxy: 7n,
  system: 11n,
  planet: 0,
  satellite: 0
}

const record = {
  universeId: 'origin',
  region: 0x2e00,
  galaxy: 7n,
  system: 11n,
  templateId: 'temperate',
  templateVersion: 1,
  configHash: 'hash',
  generationVersion: 1,
  generationHash: 'gen',
  starClass: 'yellow',
  starCount: 1,
  seed: 'seed',
  planetCount: 2,
  planets: [
    {
      index: 1,
      biome: 'lush',
      variant: 'continental',
      size: 'medium',
      hazard: 'low',
      habitability: 0.8,
      homeworldEligible: true,
      resourceBias: 'balanced',
      richness: 1,
      orbitDistanceAu: 1,
      satelliteCount: 1,
      satellites: [],
      tags: []
    },
    {
      index: 2,
      biome: 'rocky',
      variant: 'cratered',
      size: 'small',
      hazard: 'moderate',
      habitability: 0.2,
      homeworldEligible: true,
      resourceBias: 'ironOre',
      richness: 1.4,
      orbitDistanceAu: 2,
      satelliteCount: 0,
      satellites: [],
      tags: []
    }
  ],
  settlerCount: 1,
  status: 'active' as const
}

const player = (id: string, discovered = true) =>
  ({
    id,
    planets: [],
    discoveredSystems: discovered ? { '1:1:11': { at: 1, scans: 1 } } : {}
  }) as any

const buildState = () => {
  const viewer = player('viewer')
  const neighbor = player('neighbor')
  neighbor.planets = [
    {
      id: 'planet_neighbor_1',
      name: '邻居母星',
      position: { galaxy: 1, system: 11, position: 2 },
      visualId: 'verdant-home',
      coordinate: {
        universeId: 'origin',
        region: '11776',
        galaxy: '7',
        system: '11',
        planet: 2,
        satellite: 0
      }
    }
  ]
  const state = {
    universeId: 'origin',
    viewSystems: {
      [viewSystemKey(coordinate)]: { galaxy: 1, system: 11 }
    },
    players: { viewer, neighbor },
    coordinateRegistry: {
      listSystems: () => [{ record, status: 'active', keyId: 'k', createdAt: 1 }],
      findSystem: () => ({ record, status: 'active', keyId: 'k', createdAt: 1 })
    }
  } as unknown as ServerState
  return { state, viewer, neighbor }
}

describe('starmap 只读聚合', () => {
  it('发行区与星系只返回已注册恒星系骨架', () => {
    const { state, viewer } = buildState()
    const region = regionView(state, viewer, 0x2e00)
    expect(region.ok).toBe(true)
    expect(region.galaxies).toEqual([{ galaxy: '7', systemCount: 1, planetCount: 2 }])
    const galaxy = galaxyView(state, { cycle: 1 } as any, viewer, 0x2e00, 7n)
    expect(galaxy.systems?.[0]).toMatchObject({ system: '11', scanned: true })
  })

  it('未扫描恒星系不下发行星档案', () => {
    const { state, viewer } = buildState()
    viewer.discoveredSystems = {}
    const result = systemView(state, { cycle: 1 } as any, viewer, 0x2e00, 7n, 11n)
    expect(result.ok).toBe(true)
    expect(result.detail?.scanned).toBe(false)
    expect(result.detail?.planets).toBeUndefined()
  })

  it('已扫描时给行星档案与同系邻居投影，不给邻居坐标', () => {
    const { state, viewer } = buildState()
    const result = systemView(state, { cycle: 1 } as any, viewer, 0x2e00, 7n, 11n)
    expect(result.detail?.planets).toHaveLength(2)
    expect(result.detail?.neighbors).toEqual([
      { position: 2, name: '邻居母星', visualId: 'verdant-home', occupied: true }
    ])
    expect(JSON.stringify(result)).not.toContain('planet_neighbor_1')
    expect(JSON.stringify(result)).not.toContain('"coordinate"')
  })
})