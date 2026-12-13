/**
 * 游戏上下文：显式持有内容索引与插件监督器。
 *
 * 新代码应通过 `GameContext` 获取内容/插件；`resolvePlugins` / `resolveContent`
 * 保留 undefined 时回退进程级单例的兼容行为，便于迁移期逐步替换。
 */
import type { ContentIndex } from '@/content/runtime'
import type { PluginSupervisor } from '@/plugins/supervisor'
import { getActiveContent } from '@/content/active'
import { getActivePlugins } from '@/plugins/active'
import type { World } from './types'

export interface GameContext {
  readonly content: ContentIndex
  readonly plugins: PluginSupervisor | null
}

export interface GameContextInit {
  content?: ContentIndex
  plugins?: PluginSupervisor | null
}

/** 只提供部分字段的上下文引用；未提供的字段回退进程级单例（迁移期兼容）。 */
export interface GameContextRef {
  content?: ContentIndex
  plugins?: PluginSupervisor | null
}

/** 创建显式上下文；未提供的内容回退当前活动内容，插件默认无（避免隐式共享）。 */
export const createGameContext = (init: GameContextInit = {}): GameContext => ({
  content: init.content ?? getActiveContent(),
  plugins: init.plugins ?? null
})

/** 进程级默认上下文；仅供尚未注入的兼容调用点使用。 */
export const defaultGameContext = (): GameContext => ({
  content: getActiveContent(),
  plugins: getActivePlugins()
})

/** 显式注入优先，否则回退进程级默认（迁移期兼容，调用点应逐步收敛）。 */
export const gameContextOf = (world: Pick<World, 'context'>): GameContext => world.context ?? defaultGameContext()

export const pluginsOf = (world: Pick<World, 'context'>): PluginSupervisor | null => gameContextOf(world).plugins

export const contentOf = (world: Pick<World, 'context'>): ContentIndex => gameContextOf(world).content

/** undefined 表示“调用方未注入”，回退进程级单例；null 表示显式无插件。 */
export const resolvePlugins = (plugins?: PluginSupervisor | null): PluginSupervisor | null =>
  plugins === undefined ? getActivePlugins() : plugins

/** undefined 表示“调用方未注入”，回退当前活动内容。 */
export const resolveContent = (content?: ContentIndex): ContentIndex => content ?? getActiveContent()
