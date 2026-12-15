import { describe, expect, it } from 'vitest'
import { resolveSaveImport } from '../../server/admin/saveImport'
import { createState } from '../../server/state'
import { initializePlayer } from '@/logic/playerBootstrap'
import { createInitialPlanet } from '@/logic/planetLogic'

const filePlayer = (id: string, name: string) => {
  const player = initializePlayer(id, name)
  player.planets = [createInitialPlanet(id)]
  return player
}

const setup = () => {
  const state = createState({})
  state.accounts.p2 = {
    id: 'p2',
    name: 'Target',
    locale: 'zh-CN',
    createdAt: 1,
    lastSeenAt: 1,
    tokens: {},
    profile: { bio: 'target bio', avatarUrl: '' },
    status: 'active',
    role: 'player'
  }
  return {
    state,
    lookup: {
      account: (id: string) => state.accounts[id],
      player: (id: string) => state.players[id]
    }
  }
}

describe('后台导入存档校验', () => {
  it('按文件内玩家 ID 导入到已有账号，并重写账号资料', () => {
    const { lookup } = setup()
    const player = filePlayer('p2', 'File Name')
    const result = resolveSaveImport({ player }, lookup)
    expect(result.ok).toBe(true)
    if (!result.ok) return
    expect(result.targetId).toBe('p2')
    expect(result.sourceId).toBe('p2')
    expect(result.existing).toBe(false)
    expect(result.player.name).toBe('Target')
    expect(result.player.profile?.bio).toBe('target bio')
  })

  it('指定 targetId 时把文件内玩家 ID 重写到目标账号', () => {
    const { lookup } = setup()
    const player = filePlayer('p1', 'Source')
    const result = resolveSaveImport({ player, targetId: 'p2' }, lookup)
    expect(result.ok).toBe(true)
    if (!result.ok) return
    expect(result.targetId).toBe('p2')
    expect(result.sourceId).toBe('p1')
    expect(result.player.id).toBe('p2')
    expect(result.player.planets.every(planet => planet.ownerId === 'p2')).toBe(true)
  })

  it('目标账号不存在时拒绝导入', () => {
    const { lookup } = setup()
    const player = filePlayer('p_missing', 'Missing')
    expect(resolveSaveImport({ player }, lookup)).toEqual({ ok: false, error: 'target_not_found' })
  })

  it('非法玩家结构与非法目标 ID 被拒绝', () => {
    const { lookup } = setup()
    expect(resolveSaveImport({ player: { id: 'p2' } }, lookup)).toEqual({ ok: false, error: 'invalid_save' })
    const player = filePlayer('p2', 'Target')
    expect(resolveSaveImport({ player, targetId: '../escape' }, lookup)).toEqual({
      ok: false,
      error: 'invalid_target'
    })
  })
})
