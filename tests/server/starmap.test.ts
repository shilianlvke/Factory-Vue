import { describe, expect, it } from 'vitest'
import { LOCAL_NETWORK_NODE_CAP, localView } from '../../server/starmap/local'
import { systemView } from '../../server/starmap/service'
import type { ServerState } from '../../server/state'
import { FIXED_GALAXY, systemFromOrdinal } from '../../src/core/coordinates'

const SYSTEM = systemFromOrdinal(11).toString()

const coordinate = {
  universeId: 'origin',
  region: 0x2e00,
  galaxy: FIXED_GALAXY,
  system: systemFromOrdinal(11),
  planet: 0,
  satellite: 0
}

const record = {
  universeId: 'origin',
  region: 0x2e00,
  galaxy: FIXED_GALAXY,
  system: systemFromOrdinal(11),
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
    discoveredSystems: discovered ? { 'origin:2e00:aaaaaaaaaaaa:aaaaaa0000000b': { at: 1 } } : {}
  }) as any

const buildState = () => {
  const viewer = player('viewer')
  const neighbor = player('neighbor')
  neighbor.planets = [
    {
      id: 'planet_neighbor_1',
      name: '邻居母星',
      position: { galaxy: FIXED_GALAXY, system: 11, position: 2 },
      visualId: 'verdant-home',
      coordinate: {
        universeId: 'origin',
        region: '2e00',
        galaxy: FIXED_GALAXY.toString(16).padStart(12, '0'),
        system: systemFromOrdinal(11).toString(16).padStart(14, '0'),
        planet: 2,
        satellite: 0
      }
    }
  ]
  const state = {
    universeId: 'origin',
    players: { viewer, neighbor },
    coordinateRegistry: {
      listSystems: () => [{ record, status: 'active', keyId: 'k', createdAt: 1 }],
      findSystem: () => ({ record, status: 'active', keyId: 'k', createdAt: 1 })
    }
  } as unknown as ServerState
  return { state, viewer, neighbor }
}

describe('starmap 只读聚合', () => {
  it('未扫描恒星系不下发行星档案', () => {
    const { state, viewer } = buildState()
    viewer.discoveredSystems = {}
    const result = systemView(state, viewer, 0x2e00, FIXED_GALAXY, systemFromOrdinal(11))
    expect(result.ok).toBe(true)
    expect(result.detail?.scanned).toBe(false)
    expect(result.detail?.planets).toBeUndefined()
  })

  it('已扫描时给行星档案与同系邻居投影，不给邻居坐标', () => {
    const { state, viewer } = buildState()
    const result = systemView(state, viewer, 0x2e00, FIXED_GALAXY, systemFromOrdinal(11))
    expect(result.detail?.planets).toHaveLength(2)
    expect(result.detail?.neighbors).toEqual([
      { position: 2, name: '邻居母星', visualId: 'verdant-home', occupied: true }
    ])
    expect(JSON.stringify(result)).not.toContain('planet_neighbor_1')
    expect(JSON.stringify(result)).not.toContain('"coordinate"')
  })

  it('局部星图返回 5 跳最近邻网络与第 5 跳后的星海方向', () => {
    const { state, viewer } = buildState()
    const view = localView(state, viewer, 0x2e00, coordinate, 'catalog-key', 4)
    expect(view.maxHops).toBe(5)
    expect(view.anchor.system).toBe(SYSTEM)
    expect(view.warpRangeLy).toBe(4)
    expect(view.systems.length).toBeGreaterThan(63)
    expect(view.systems.length).toBeLessThanOrEqual(LOCAL_NETWORK_NODE_CAP)
    expect(view.systems.find(system => system.system === SYSTEM)).toMatchObject({ depth: 0, scanned: true })
    expect(view.systems.every(system => system.depth >= 0 && system.depth <= 5)).toBe(true)
    expect(new Set(view.systems.map(system => system.depth))).toEqual(new Set([0, 1, 2, 3, 4, 5]))
    expect(view.links).toHaveLength(view.systems.length - 1)

    const children = new Map<string, string[]>()
    for (const link of view.links) {
      children.set(link.from, [...(children.get(link.from) ?? []), link.to])
    }
    expect(view.systems.some(system => system.depth > 0 && system.depth < 5 && !children.has(system.system))).toBe(true)

    const reached = new Set<string>([SYSTEM])
    const queue = [SYSTEM]
    while (queue.length) {
      for (const child of children.get(queue.shift()!) ?? []) {
        if (reached.has(child)) continue
        reached.add(child)
        queue.push(child)
      }
    }
    expect(reached.size).toBe(view.systems.length)

    const depthBySystem = new Map(view.systems.map(system => [system.system, system.depth]))
    expect(view.frontier.length).toBeGreaterThan(0)
    expect(view.frontier.every(ray => depthBySystem.get(ray.from) === 5)).toBe(true)
    expect(view.frontier.every(ray => ray.lengthLy > 0 && ray.lengthLy <= 2.4)).toBe(true)
    expect(view.extentLy).toBeGreaterThanOrEqual(Math.max(...view.systems.map(system => system.distanceLy)))
  })

  it('固定星系与 32 位编号可以稳定换算', () => {
    expect(systemFromOrdinal(11).toString(16)).toBe('aaaaaa0000000b')
  })
})
