import { describe, expect, it } from 'vitest'
import { applyCommand, CHAT_COOLDOWN_MS, MAX_CHAT_LENGTH } from '@/core/commands'
import { createEngineContext } from '@/core/types'
import { createWorld } from '@/core/world'
import * as playerBootstrap from '@/logic/playerBootstrap'
import type { BuildingId } from '@/types/factory'

const setup = () => {
  const player = playerBootstrap.initializePlayer('p1', 'Tester')
  const world = createWorld({ player, players: [player], planets: {}, debrisFields: {}, locale: 'zh-CN' })
  let clock = 1_000
  const ctx = createEngineContext({
    t: key => key,
    emit: () => undefined,
    now: () => clock,
    random: () => 0.5
  })
  return {
    world,
    player,
    ctx,
    advance: (ms: number) => {
      clock += ms
    }
  }
}

describe('applyCommand', () => {
  it('建造矿井并写入工厂建筑列表', () => {
    const { world, player, ctx } = setup()
    const result = applyCommand(world, ctx, { type: 'factory.build', buildingType: 'mine', level: 1 })
    expect(result.ok).toBe(true)
    expect(player.factory.factory.buildings.some(building => building.type === 'mine')).toBe(true)
  })

  it('未知建筑类型被拒绝', () => {
    const { world, ctx } = setup()
    const result = applyCommand(world, ctx, {
      type: 'factory.build',
      buildingType: 'not-a-building' as BuildingId,
      level: 1
    })
    expect(result.ok).toBe(false)
  })

  it('聊天受冷却与长度限制', () => {
    const { world, ctx, advance, player } = setup()
    const longText = 'x'.repeat(MAX_CHAT_LENGTH + 20)
    expect(applyCommand(world, ctx, { type: 'chat.send', text: longText }).ok).toBe(true)
    expect(player.chatMessages?.at(-1)?.text).toHaveLength(MAX_CHAT_LENGTH)
    expect(applyCommand(world, ctx, { type: 'chat.send', text: 'second' }).ok).toBe(false)
    advance(CHAT_COOLDOWN_MS)
    expect(applyCommand(world, ctx, { type: 'chat.send', text: 'third' }).ok).toBe(true)
  })

  it('空聊天内容被拒绝', () => {
    const { world, ctx } = setup()
    expect(applyCommand(world, ctx, { type: 'chat.send', text: '   ' }).ok).toBe(false)
  })

  it('操作不存在的建筑实例失败', () => {
    const { world, ctx } = setup()
    expect(applyCommand(world, ctx, { type: 'factory.toggle', instanceId: 'missing' }).ok).toBe(false)
  })
})
