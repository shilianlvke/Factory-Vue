import { describe, expect, it } from 'vitest'
import { createCoordinateKeyRing } from '../../server/registry/keys'
import { permuteCoordinate, unpermuteCoordinate } from '../../server/registry/feistel'
import { CoordinateAllocator } from '../../server/registry/allocator'
import { CoordinateRegistry } from '../../server/registry/registry'
import { RegistryError } from '../../server/registry/types'
import { getTemplate } from '@/logic/worldgen'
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
  it('Feistel 在 48/56 位上可逆且不越界', () => {
    for (const bits of [48, 56] as const) {
      const max = 1n << BigInt(bits)
      for (const value of [0n, 1n, 2n, max / 3n, max - 1n]) {
        const encoded = permuteCoordinate(value, bits, keyRing.get().galaxyKey, 'galaxy')
        expect(encoded).toBeGreaterThanOrEqual(0n)
        expect(encoded).toBeLessThan(max)
        expect(unpermuteCoordinate(encoded, bits, keyRing.get().galaxyKey, 'galaxy')).toBe(value)
      }
    }
  })

  it('分配器跳过已占用编号并推进计数器', () => {
    const allocator = new CoordinateAllocator(keyRing)
    const first = allocator.allocate({
      scope: 'origin:240e:0000000019e2',
      bits: 56,
      domain: 'system',
      isUsed: () => false
    })
    const second = allocator.allocate({
      scope: 'origin:240e:0000000019e2',
      bits: 56,
      domain: 'system',
      isUsed: value => value === first.value
    })
    expect(second.value).not.toBe(first.value)
    expect(allocator.counter('origin:240e:0000000019e2')).toBe(3n)
  })

  it('候选落位可以显式注册星系与恒星系', () => {
    const registry = newRegistry()
    const region = 0x240e
    const galaxy = registry.registerGalaxy({
      universeId: 'origin',
      region,
      galaxy: 12345n,
      seed: '0123456789abcdef'
    })
    expect(galaxy.galaxy).toBe(12345n)
    const system = registry.registerSystem({
      universeId: 'origin',
      region,
      galaxy: galaxy.galaxy,
      system: 67890n,
      template: getTemplate('temperate')!,
      config: { seed: '0123456789abcdef' }
    })
    expect(system.record.galaxy).toBe(12345n)
    expect(system.record.system).toBe(67890n)
    expect(registry.findSystem('origin', region, 12345n, 67890n)).toBe(system)

    expect(() =>
      registry.registerGalaxy({ universeId: 'origin', region, galaxy: 12345n })
    ).toThrowError(/已被占用/)
    expect(() =>
      registry.registerSystem({
        universeId: 'origin',
        region,
        galaxy: 12345n,
        system: 67890n,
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
    expect(registry.isPlanetOccupied('origin', system.record.region, system.record.galaxy, system.record.system, homeworld.index)).toBe(true)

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
    expect(registry.findSystem('origin', system.record.region, system.record.galaxy, system.record.system)!.record.settlerCount).toBe(1)

    registry.retireBody(first.body.coordinate)
    expect(registry.findSystem('origin', system.record.region, system.record.galaxy, system.record.system)!.record.settlerCount).toBe(0)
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