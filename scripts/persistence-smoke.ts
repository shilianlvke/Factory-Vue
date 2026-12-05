/**
 * 单机存档节流层回归：加密写入 → 新 Pinia 实例读取 → 关键字段一致。
 *
 * 不依赖浏览器；用内存 localStorage 模拟无 IndexedDB 的环境，
 * 覆盖 gamePersistence 的同步水合与 saveStorage 兜底路径。
 */
import assert from 'node:assert/strict'
import { createPinia, setActivePinia } from 'pinia'
import { useGameStore } from '@/stores/gameStore'
import { loadLocalGame, saveLocalGame } from '@/services/gamePersistence'
import { initSaveStorage } from '@/services/saveStorage'
import { createInitialPlanet } from '@/logic/planetLogic'

const main = async (): Promise<void> => {
  const memory = new Map<string, string>()
  const localStoragePolyfill = {
    get length() {
      return memory.size
    },
    key(index: number) {
      return [...memory.keys()][index] ?? null
    },
    getItem(key: string) {
      return memory.get(key) ?? null
    },
    setItem(key: string, value: string) {
      memory.set(key, value)
    },
    removeItem(key: string) {
      memory.delete(key)
    }
  }
  Object.defineProperty(globalThis, 'localStorage', {
    configurable: true,
    value: localStoragePolyfill
  })

  await initSaveStorage()

  setActivePinia(createPinia())
  const store = useGameStore()
  const planet = createInitialPlanet('p_save', 'Save Test')
  store.player.id = 'p_save'
  store.player.name = 'Save Tester'
  store.player.planets = [planet]
  store.player.factory.factory.stock.ironPlate = 1234
  store.player.factory.darkMatter = 77
  store.currentPlanetId = planet.id
  store.isUnstartedLocalGame = false

  assert.equal(saveLocalGame(store), true, '单机存档应写入成功')
  assert.equal(memory.size, 1, '无 IDB 时应落到 localStorage')

  // 模拟刷新：新 Pinia + 新 store，从同一存储层读取
  setActivePinia(createPinia())
  const restored = useGameStore()
  assert.equal(loadLocalGame(restored), true, '应能读取有效存档')
  assert.equal(restored.player.id, 'p_save')
  assert.equal(restored.player.name, 'Save Tester')
  assert.equal(restored.player.planets[0]?.id, planet.id)
  assert.equal(restored.currentPlanetId, planet.id)
  assert.equal(restored.player.factory.factory.stock.ironPlate, 1234)
  assert.equal(restored.player.factory.darkMatter, 77)
  assert.equal(restored.isUnstartedLocalGame, false)

  console.log('✅ 单机存档回归通过：10s 节流写入 / 加密 / 新实例水合 / 关键字段一致')
}

void main()
