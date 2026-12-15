import { afterEach, describe, expect, it } from 'vitest'
import { createContentIndex } from '@/content/runtime'
import type { ContentPackBundle } from '@/content/schema'
import { createGameContext, contentOf, pluginsOf } from '@/core/context'
import { setActivePlugins } from '@/plugins/active'
import { PluginSupervisor } from '@/plugins/supervisor'
import { createWorld } from '@/core/world'
import { initializePlayer } from '@/logic/playerBootstrap'

const pack = (id: string): ContentPackBundle => ({
  manifest: { id, name: id, version: '1.0.0', schemaVersion: 1, gameVersion: '2.0.0', content: [] },
  items: [],
  recipes: [],
  buildings: [],
  techs: [],
  categories: []
})

const worldWith = (context: ReturnType<typeof createGameContext>) => {
  const player = initializePlayer('p1', 'Tester')
  return createWorld({ player, players: [player], planets: {}, debrisFields: {}, locale: 'zh-CN', context })
}

afterEach(() => setActivePlugins(null))

describe('GameContext', () => {
  it('两个上下文的内容与插件互不影响', async () => {
    const contentA = createContentIndex([pack('pack-a')])
    const contentB = createContentIndex([pack('pack-b')])
    const pluginsA = await PluginSupervisor.create([], { content: contentA })
    const pluginsB = await PluginSupervisor.create([], { content: contentB })
    const worldA = worldWith(createGameContext({ content: contentA, plugins: pluginsA }))
    const worldB = worldWith(createGameContext({ content: contentB, plugins: pluginsB }))

    expect(contentOf(worldA)).toBe(contentA)
    expect(contentOf(worldB)).toBe(contentB)
    expect(pluginsOf(worldA)).toBe(pluginsA)
    expect(pluginsOf(worldB)).toBe(pluginsB)
    expect(pluginsA.simHash).not.toBe(pluginsB.simHash)
  })

  it('显式 plugins: null 不回落进程级单例', () => {
    setActivePlugins({ simHash: 'global' } as unknown as PluginSupervisor)
    const context = createGameContext({ content: createContentIndex(), plugins: null })
    const world = worldWith(context)
    expect(pluginsOf(world)).toBeNull()
  })

  it('未设置上下文时保持兼容，回退进程级单例', async () => {
    const plugins = await PluginSupervisor.create([])
    setActivePlugins(plugins)
    // 未传 context 的 World 走迁移期兼容回退
    const legacyWorld = createWorld({
      player: initializePlayer('p2', 'Legacy'),
      planets: {},
      debrisFields: {},
      locale: 'zh-CN'
    })
    expect(pluginsOf(legacyWorld)).toBe(plugins)
  })
})
