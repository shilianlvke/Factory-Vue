import { describe, expect, it } from 'vitest'
import { FIXED_GALAXY, SYSTEM_ORDINAL_MAX, systemFromOrdinal } from '@/core/coordinates'
import { getTemplate } from '@/logic/worldgen'
import { CoordinateAllocator } from '../../server/registry/allocator'
import { createCoordinateKeyRing } from '../../server/registry/keys'
import { CoordinateRegistry } from '../../server/registry/registry'
import { RegistryError } from '../../server/registry/types'
import { createState, parseState, serializeState } from '../../server/state'

const keyRing = createCoordinateKeyRing({ test: 'registry-secret' }, 'test', 1)

const newRegistry = (): CoordinateRegistry => new CoordinateRegistry(keyRing)

const registerSystem = (registry: CoordinateRegistry, region = 0x240e) => {
  const galaxy = registry.registerGalaxy({ universeId: 'origin', region })
  const system = registry.registerSystem({
    universeId: 'origin',
    region,
    galaxy: galaxy.galaxy,
    template: getTemplate('temperate')!
  })
  return { galaxy, system }
}

describe('coordinate registry', () => {
  it('分配器从 1 开始分配 32 位顺序号并跳号', () => {
    const allocator = new CoordinateAllocator()
    const first = allocator.allocate({
      scope: 'origin:240e',
      limit: SYSTEM_ORDINAL_MAX,
      isUsed: () => false
    })
    const second = allocator.allocate({
      scope: 'origin:240e',
      limit: SYSTEM_ORDINAL_MAX,
      isUsed: value => value === first.value
    })
    expect(first.value).toBe(1n)
    expect(second.value).toBe(2n)
    expect(allocator.counter('origin:240e')).toBe(3n)
  })

  it('候选落位可以显式注册固定星系与 32 位恒星系', () => {
    const registry = newRegistry()
    const region = 0x240e
    const galaxy = registry.registerGalaxy({
      universeId: 'origin',
      region,
      galaxy: FIXED_GALAXY,
      seed: '0123456789abcdef'
    })
    expect(galaxy.galaxy).toBe(FIXED_GALAXY)
    expect(registry.registerGalaxy({ universeId: 'origin', region })).toBe(galaxy)
    const systemValue = systemFromOrdinal(67890)
    const system = registry.registerSystem({
      universeId: 'origin',
      region,
      galaxy: galaxy.galaxy,
      system: systemValue,
      template: getTemplate('temperate')!,
      config: { seed: '0123456789abcdef' }
    })
    expect(system.record.galaxy).toBe(FIXED_GALAXY)
    expect(system.record.system).toBe(systemValue)
    expect(registry.findSystem('origin', region, FIXED_GALAXY, systemValue)).toBe(system)

    expect(() => registry.registerGalaxy({ universeId: 'origin', region, galaxy: 12345n })).toThrowError(/固定值/)
    expect(() =>
      registry.registerSystem({
        universeId: 'origin',
        region,
        galaxy: FIXED_GALAXY,
        system: systemValue,
        template: getTemplate('temperate')!
      })
    ).toThrowError(/已被占用/)
  })

  it('父级优先、行星唯一、卫星不可归属', () => {
    const registry = newRegistry()
    expect(() =>
      registry.registerSystem({
        universeId: 'origin',
        region: 0x240e,
        galaxy: 1n,
        template: getTemplate('temperate')!
      })
    ).toThrowError(RegistryError)

    const { system } = registerSystem(registry)
    const homeworld = system.record.planets.find(planet => planet.homeworldEligible)!
    const base = registry.materializePlanet({
      universeId: 'origin',
      region: system.record.region,
      galaxy: system.record.galaxy,
      system: system.record.system,
      planet: homeworld.index,
      ownerId: 'account-a',
      baseId: 'base-a'
    })
    expect(base.kind).toBe('planet')
    expect(
      registry.isPlanetOccupied(
        'origin',
        system.record.region,
        system.record.galaxy,
        system.record.system,
        homeworld.index
      )
    ).toBe(true)

    expect(() =>
      registry.materializePlanet({
        universeId: 'origin',
        region: system.record.region,
        galaxy: system.record.galaxy,
        system: system.record.system,
        planet: homeworld.index,
        ownerId: 'account-b'
      })
    ).toThrowError(/已有其他玩家/)

    const withMoon = system.record.planets.find(planet => planet.satelliteCount > 0)
    if (withMoon) {
      const moon = registry.materializeSatellite({
        universeId: 'origin',
        region: system.record.region,
        galaxy: system.record.galaxy,
        system: system.record.system,
        planet: withMoon.index,
        satellite: 1
      })
      expect(moon.kind).toBe('satellite')
      expect(moon.ownerId).toBeUndefined()
    }
  })

  it('落位幂等、退休不复用', () => {
    const registry = newRegistry()
    const { system } = registerSystem(registry)
    const homeworld = system.record.planets.find(planet => planet.homeworldEligible)!
    const input = {
      universeId: 'origin',
      requestId: 'claim-1',
      accountId: 'account-a',
      galaxy: system.record.galaxy,
      system: system.record.system,
      planet: homeworld.index,
      baseId: 'base-a'
    }
    const first = registry.claimPlanet(input)
    const second = registry.claimPlanet(input)
    expect(second.body.createdAt).toBe(first.body.createdAt)
    expect(
      registry.findSystem('origin', system.record.region, system.record.galaxy, system.record.system)!.record
        .settlerCount
    ).toBe(1)

    registry.retireBody(first.body.coordinate)
    expect(
      registry.findSystem('origin', system.record.region, system.record.galaxy, system.record.system)!.record
        .settlerCount
    ).toBe(0)
    expect(() =>
      registry.materializePlanet({
        universeId: 'origin',
        region: system.record.region,
        galaxy: system.record.galaxy,
        system: system.record.system,
        planet: homeworld.index,
        ownerId: 'account-c'
      })
    ).toThrowError(RegistryError)
  })

  it('同一账号在同一宇宙只能落位一个行星', () => {
    const registry = newRegistry()
    const first = registerSystem(registry)
    const second = registerSystem(registry)
    const firstHome = first.system.record.planets.find(planet => planet.homeworldEligible)!
    const secondHome = second.system.record.planets.find(planet => planet.homeworldEligible)!
    registry.claimPlanet({
      universeId: 'origin',
      requestId: 'claim-a',
      accountId: 'account-a',
      galaxy: first.system.record.galaxy,
      system: first.system.record.system,
      planet: firstHome.index
    })
    expect(() =>
      registry.claimPlanet({
        universeId: 'origin',
        requestId: 'claim-b',
        accountId: 'account-a',
        galaxy: second.system.record.galaxy,
        system: second.system.record.system,
        planet: secondHome.index
      })
    ).toThrowError(RegistryError)
  })

  it('快照往返保留坐标与计数器', () => {
    const registry = newRegistry()
    const { system } = registerSystem(registry)
    const homeworld = system.record.planets.find(planet => planet.homeworldEligible)!
    const body = registry.materializePlanet({
      universeId: 'origin',
      region: system.record.region,
      galaxy: system.record.galaxy,
      system: system.record.system,
      planet: homeworld.index,
      ownerId: 'account-a'
    })
    const snapshot = JSON.parse(JSON.stringify(registry)) as ReturnType<CoordinateRegistry['toJSON']>
    const loaded = CoordinateRegistry.fromJSON(snapshot, keyRing)
    expect(loaded.findBody(body.coordinate)?.ownerId).toBe('account-a')
    expect(loaded.listSystems()).toHaveLength(1)
    expect(loaded.listBodies()).toHaveLength(1)
  })

  it('世界状态序列化后可恢复注册表', () => {
    const state = createState({ coordinateKeys: keyRing })
    const galaxy = state.coordinateRegistry!.registerGalaxy({ universeId: 'origin', region: 0x240e })
    state.coordinateRegistry!.registerSystem({
      universeId: 'origin',
      region: 0x240e,
      galaxy: galaxy.galaxy,
      template: getTemplate('temperate')!
    })
    const raw = serializeState(state)
    const loaded = parseState(raw, undefined, keyRing)
    expect(loaded?.coordinateRegistry?.listSystems()).toHaveLength(1)
    expect(parseState(raw, undefined)).toBeNull()
  })
})
