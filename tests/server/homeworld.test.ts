import { describe, expect, it } from 'vitest'
import { collectVisiblePlanets } from '@/core/protocol'
import type { World } from '@/core/types'
import { createCandidateBatch } from '@/logic/starmap'
import { getTemplate } from '@/logic/worldgen'
import { claimHomeworld, HomeworldClaimError } from '../../server/homeworld/service'
import { createPlayerForAccount } from '../../server/playerFactory'
import { createCoordinateKeyRing } from '../../server/registry/keys'
import { type Account, createState } from '../../server/state'

const keys = createCoordinateKeyRing({ test: 'homeworld-secret' }, 'test', 1)

const account = (id: string): Account => ({
  id,
  name: id,
  locale: 'zh-CN',
  createdAt: 1,
  lastSeenAt: 1,
  profile: { bio: '', avatarUrl: '', displayName: id }
})

const setup = () => {
  const state = createState({ coordinateKeys: keys, universeId: 'origin' })
  const owner = account('account-a')
  state.accounts[owner.id] = owner
  const template = getTemplate('temperate')!
  const batch = createCandidateBatch({
    accountId: owner.id,
    universeId: 'origin',
    region: 0x240e,
    template,
    nonce: 0,
    now: 1_000
  })
  const candidate = batch.systems.find(system => system.record.planets.some(planet => planet.homeworldEligible))!
  const planet = candidate.record.planets.find(item => item.homeworldEligible)!
  return { state, owner, candidate, planet, template, batch }
}

describe('homeworld claim', () => {
  it('候选落位写入注册表与账号 spawn，重复请求幂等', () => {
    const { state, owner, candidate, planet, template, batch } = setup()
    const input = {
      state,
      account: owner,
      universeId: 'origin',
      candidate,
      template,
      config: batch.config,
      planetIndex: planet.index,
      requestId: 7,
      name: '新家园'
    }
    const first = claimHomeworld(input)
    const second = claimHomeworld(input)
    expect(second).toEqual(first)
    expect(first.coordinate.galaxy).toBe(candidate.galaxy.toString(16).padStart(12, '0'))
    expect(owner.profile?.spawns?.origin).toEqual(first)
    const entry = state.coordinateRegistry!.findSystem(
      'origin',
      candidate.record.region,
      candidate.galaxy,
      candidate.system
    )
    expect(entry?.record.generationHash).toBe(candidate.record.generationHash)
    expect(
      state.coordinateRegistry!.isPlanetOccupied(
        'origin',
        candidate.record.region,
        candidate.galaxy,
        candidate.system,
        planet.index
      )
    ).toBe(true)
  })

  it('同一 claimId 跨 requestId 重试仍幂等', () => {
    const { state, owner, candidate, planet, template, batch } = setup()
    const base = {
      state,
      account: owner,
      universeId: 'origin',
      candidate,
      template,
      config: batch.config,
      planetIndex: planet.index,
      claimId: 'stable-claim'
    }
    const first = claimHomeworld({ ...base, requestId: 1 })
    const retry = claimHomeworld({ ...base, requestId: 2 })
    expect(retry).toEqual(first)
    expect(retry.claimId).toBe('claim_stable-claim')
  })

  it('同一账号已有 spawn 后拒绝其他候选', () => {
    const { state, owner, candidate, planet, template, batch } = setup()
    claimHomeworld({
      state,
      account: owner,
      universeId: 'origin',
      candidate,
      template,
      config: batch.config,
      planetIndex: planet.index,
      requestId: 10
    })
    expect(() =>
      claimHomeworld({
        state,
        account: owner,
        universeId: 'origin',
        candidate,
        template,
        config: batch.config,
        planetIndex: planet.index,
        requestId: 11
      })
    ).toThrowError(HomeworldClaimError)
  })

  it('同一真实恒星系的两名玩家共享显示恒星系、槽位不冲突', () => {
    const { state, owner, candidate, template, batch } = setup()
    const other = account('account-b')
    other.profile = { bio: '', avatarUrl: '', displayName: 'b' }
    state.accounts[other.id] = other
    const eligible = candidate.record.planets.filter(planet => planet.homeworldEligible)
    expect(eligible.length).toBeGreaterThan(1)
    claimHomeworld({
      state,
      account: owner,
      universeId: 'origin',
      candidate,
      template,
      config: batch.config,
      planetIndex: eligible[0]!.index,
      requestId: 21
    })
    claimHomeworld({
      state,
      account: other,
      universeId: 'origin',
      candidate,
      planetIndex: eligible[1]!.index,
      requestId: 22
    })
    const first = createPlayerForAccount(state, {} as World, owner)
    const second = createPlayerForAccount(state, {} as World, other)
    expect(second.planets[0]!.position.galaxy).toBe(first.planets[0]!.position.galaxy)
    expect(second.planets[0]!.position.system).toBe(first.planets[0]!.position.system)
    expect(second.planets[0]!.position.position).not.toBe(first.planets[0]!.position.position)
    expect(second.discoveredSystems).toBeDefined()
    expect(Object.keys(second.discoveredSystems ?? {})).toHaveLength(1)
    expect(Object.keys(second.discoveredSystems ?? {})[0]!.split(':')).toHaveLength(4)
    const world = {
      player: first,
      players: [first, second],
      planets: {},
      debrisFields: {},
      locale: 'zh-CN',
      gameSpeed: 1
    } as World
    expect(Object.values(collectVisiblePlanets(world, first))).toHaveLength(1)
  })

  it('spawn 优先于旧 homeworld，并写入权威 coordinate 与视图槽位', () => {
    const { state, owner, candidate, planet, template, batch } = setup()
    const spawn = claimHomeworld({
      state,
      account: owner,
      universeId: 'origin',
      candidate,
      template,
      config: batch.config,
      planetIndex: planet.index,
      requestId: 12,
      name: '新家园'
    })
    const player = createPlayerForAccount(state, {} as World, owner)
    expect(player.spawn?.claimId).toBe(spawn.claimId)
    expect(player.homeworldPlanetId).toBe(`planet_${owner.id}_1`)
    const home = player.planets[0]!
    expect(home.coordinate).toEqual(spawn.coordinate)
    expect(home.name).toBe('新家园')
    expect(home.baseId).toBe(`base_planet_${owner.id}_1`)
    expect(home.position.galaxy).toBeGreaterThan(0)
    expect(state.players[owner.id]).toBe(player)
  })
})
