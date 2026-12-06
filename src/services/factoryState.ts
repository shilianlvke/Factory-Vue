import { markRaw, toRaw } from 'vue'
import { useGameStore } from '@/stores/gameStore'
import type { FactoryAccount } from '@/types/factory'

type GameStore = ReturnType<typeof useGameStore>

/**
 * 把当前 `Player.factory` 从 Vue 响应式代理中摘出。
 *
 * 仿真（tickFactoryAccount）与命令层直接写这份普通对象，不再为 2400 个槽位
 * 建 Proxy；UI 依赖 `factoryRevision` 粗粒度刷新。调用方在替换 factory
 * （读档、快照、新开局）后必须重新调用一次。
 */
export function markFactoryRaw(store: GameStore = useGameStore()): FactoryAccount {
  const account = markRaw(toRaw(store.player.factory))
  if (store.player.factory !== account) store.player.factory = account
  return account
}
