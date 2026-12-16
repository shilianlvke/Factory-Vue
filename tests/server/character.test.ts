import { describe, expect, it, afterEach } from 'vitest'
import { existsSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { startServer } from '../../server/app'
import { hashToken } from '../../server/auth'
import { initializePlayer } from '@/logic/playerBootstrap'
import { createCoordinateKeyRing } from '../../server/registry/keys'
import { createState, type Account } from '../../server/state'
import { createCandidateBatch } from '@/logic/starmap'
import { getTemplate } from '@/logic/worldgen'
import { claimHomeworld } from '../../server/homeworld/service'
import { clearCharacterTraces, hasCharacter } from '../../server/character/service'
import { formatAligned } from '@/core/coordinates'
import type { GlobalOrder } from '@/logic/factory/globalMarket'

const keys = createCoordinateKeyRing({ test: 'character-secret' }, 'test', 1)
const dirs: string[] = []

afterEach(() => {
  while (dirs.length) rmSync(dirs.pop()!, { recursive: true, force: true })
})

const account = (id: string): Account => ({
  id,
  name: id.toUpperCase(),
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
  const claimed = claimHomeworld({
    state,
    account: owner,
    universeId: 'origin',
    candidate,
    template,
    config: batch.config,
    planetIndex: planet.index,
    requestId: 7,
    name: '母星'
  })
  owner.profile!.homeworld = { galaxy: 0, system: 1, orbit: 1, planetType: 'temperate', label: '母星' }
  state.globalMarket = {
    orders: [
      { id: 'order-a', ownerId: owner.id },
      { id: 'order-b', ownerId: 'account-b' }
    ] as unknown as GlobalOrder[],
    nextSequence: 2,
    lastMatchAt: 0
  } as unknown as NonNullable<typeof state.globalMarket>
  state.invites = [
    { inviteId: 'i1', inviterId: owner.id, universeId: 'origin' },
    { inviteId: 'i2', inviterId: 'account-b', universeId: 'origin' }
  ] as unknown as NonNullable<typeof state.invites>
  state.gates = {
    'origin:1': { systemId: 'origin:1', owner: owner.id, control: 62, blockaded: true },
    'origin:2': { systemId: 'origin:2', owner: 'neutral', control: 0, blockaded: false }
  } as unknown as NonNullable<typeof state.gates>
  return { state, owner, claimed }
}

describe('character delete traces', () => {
  it('释放母星归属并清空 spawn、母星选择、挂单与邀请码', () => {
    const { state, owner } = setup()
    expect(hasCharacter(state, owner.id, 'origin')).toBe(true)
    const owned = state.coordinateRegistry!.findOwnedPlanet('origin', owner.id)!

    const traces = clearCharacterTraces(state, owner.id, 'origin')

    expect(traces.releasedPlanets).toEqual([formatAligned(owned.coordinate)])
    expect(state.coordinateRegistry!.findOwnedPlanet('origin', owner.id)).toBeUndefined()
    expect(owner.profile?.spawns?.origin).toBeUndefined()
    expect(owner.profile?.homeworld).toBeUndefined()
    expect(state.globalMarket!.orders.map(order => order.id)).toEqual(['order-b'])
    expect(state.invites!.map(record => record.inviteId)).toEqual(['i2'])
    expect(traces.orders).toBe(1)
    expect(traces.invites).toBe(1)
    expect(state.gates!['origin:1']).toMatchObject({ owner: 'neutral', control: 0, blockaded: false })
    // 坐标释放可再落户：没有写墓表，也没有退休
    expect(state.coordinateRegistry!.findBody(owned.coordinate)?.status).toBe('active')
  })

  it('没有注册表与角色时只做幂等清理，不抛错', () => {
    const state = createState({ universeId: 'origin' })
    const owner = account('account-a')
    state.accounts[owner.id] = owner
    expect(hasCharacter(state, owner.id, 'origin')).toBe(false)

    const traces = clearCharacterTraces(state, owner.id, 'origin')
    expect(traces).toEqual({ releasedPlanets: [], orders: 0, invites: 0 })
  })
})

describe('character delete endpoint', () => {
  it('Bearer 鉴权后删除角色并立即落盘，呼号不一致时拒绝', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'factory-character-'))
    dirs.push(dir)
    const server = await startServer({
      port: 0,
      host: '127.0.0.1',
      staticDir: 'docs',
      dataDir: dir,
      serveStatic: false,
      tickMs: 60_000,
      autosaveMs: 60_000
    })
    try {
      const state = server.room.state
      const token = 'character-delete-token'
      const owner = account('account-a')
      owner.name = 'PILOT'
      owner.session = { hash: hashToken(token), issuedAt: 1, lastUsedAt: 1, expiresAt: Date.now() + 3_600_000 }
      owner.profile!.spawns = { [state.universeId]: { coordinate: 'x', claimId: 'c', name: '母星' } } as never
      state.accounts[owner.id] = owner
      state.players[owner.id] = initializePlayer(owner.id, owner.name)
      state.globalMarket = {
        orders: [{ id: 'order-a', ownerId: owner.id }],
        nextSequence: 1
      } as unknown as typeof state.globalMarket
      state.invites = [{ inviteId: 'i1', inviterId: owner.id, universeId: state.universeId }] as never

      const send = (confirm: string) =>
        fetch(`http://127.0.0.1:${server.port}/api/account/character/delete`, {
          method: 'POST',
          headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
          body: JSON.stringify({ confirm })
        })

      const rejected = await send('WRONG')
      expect(rejected.status).toBe(409)
      await expect(rejected.json()).resolves.toEqual({ ok: false, error: 'confirm_mismatch' })

      const response = await send('pilot')
      expect(response.status).toBe(200)
      const body = (await response.json()) as { ok: boolean; marketOrders: number; invites: number }
      expect(body).toMatchObject({ ok: true, marketOrders: 1, invites: 1 })

      expect(state.accounts[owner.id]?.profile?.spawns?.[state.universeId]).toBeUndefined()
      expect(state.players[owner.id]).toBeUndefined()
      expect(state.invites).toEqual([])
      expect(existsSync(join(dir, 'world.json'))).toBe(true)
    } finally {
      await server.close()
    }
  })
})

